import { FileSizeError } from "@/features/download/fetch-file";
import { createUniqueNamer } from "@/features/download/filename";
import type { LinkSource } from "@/features/download/links";
import { writeZip } from "@/features/download/zip";
import { AdminSessionError } from "@/lib/api/admin-session";
import { isRetryableStatus } from "@/lib/async/retry";
import type { DownloadFile } from "@/lib/validation/download";
import type { ExportDownloadFile, LostFile } from "@/lib/validation/export";
import type { WishesText } from "./api-client";
import { WISHES_FILE } from "./paths";

const WISHES_ID = "wishes-text";
/** Po tylu kolejnych plikach nieudanych przez sieć przerywamy paczkę. */
const MAX_CONNECTION_FAILURES = 3;

/**
 * Brak sieci, 5xx, urwany strumień. Trwała odmowa (np. 404) i zły rozmiar to
 * problem pliku, nie połączenia.
 */
function isConnectionFailure(error: unknown): boolean {
  if (error instanceof FileSizeError) return false;
  const { status } = error as { status?: number };
  return status === undefined || isRetryableStatus(status);
}

/** Nic nie dodano, bo każdy plik ma zły rozmiar. */
export class DamagedPackError extends Error {}

type PackFailure = {
  id: string;
  /** Nie minie po ponowieniu z lepszym łączem. */
  permanent: boolean;
  damaged: boolean;
  /** Brak, gdy nie udało się pobrać nawet linku. */
  file?: LostFile;
};

export type PackResult = {
  addedIds: string[];
  /** Łączny rozmiar dodanych plików. */
  bytes: number;
  failures: PackFailure[];
  /** Pliki, które w międzyczasie zniknęły. */
  missingIds: string[];
  wishesFailed: boolean;
  /** Skróty spisów zawartych w dodanym `wpisy.txt`. */
  wishesStamps: string[];
};

/**
 * Składa i zapisuje jedną paczkę, trzymając w pamięci jeden plik naraz.
 * `wishesText` (tylko paczka nr 1) dodaje `wpisy.txt`.
 */
export async function downloadPack({
  ids,
  links,
  wishesText,
  name,
  target,
  signal,
  skipFailed = false,
  onBytes,
}: {
  ids: readonly string[];
  links: LinkSource<ExportDownloadFile>;
  wishesText?: () => Promise<WishesText>;
  name: string;
  target: FileSystemFileHandle | null;
  signal: AbortSignal;
  /** Bez przerywania po błędach; pusta paczka to wynik, nie błąd (bez ZIP). */
  skipFailed?: boolean;
  /** Bajty plików pobranych od początku paczki (nie sumuje ponowień). */
  onBytes: (bytes: number) => void;
}): Promise<PackResult> {
  const failures: PackFailure[] = [];
  const found = new Map<string, LostFile>();
  const missingIds: string[] = [];
  let wishesFailed = false;
  let wishes: WishesText | null = null;
  let failuresInRow = 0;
  const unique = createUniqueNamer();
  let downloaded = 0;
  let completedBytes = 0;

  let expired: AdminSessionError | null = null;
  /**
   * Anulowanie i wygasła sesja panelu przerywają całą paczkę (także przy
   * „Pomiń nieudane”): to nie jest wada plików, więc żaden nie trafia do
   * straconych. Strumień ZIP w przeglądarce gubi typ błędu, więc sesję
   * pamiętamy sami.
   */
  function rethrowIfAborting(error: unknown) {
    if (error instanceof AdminSessionError) expired = error;
    if (signal.aborted || expired) throw error;
  }

  function fail(id: string, error: unknown) {
    rethrowIfAborting(error);
    const connection = isConnectionFailure(error);
    failures.push({
      id,
      permanent: !connection,
      damaged: error instanceof FileSizeError,
      file: found.get(id),
    });
    failuresInRow = connection ? failuresInRow + 1 : 0;
    if (!skipFailed && failuresInRow >= MAX_CONNECTION_FAILURES) {
      throw new Error("Przerwane: problem z połączeniem.");
    }
  }

  async function* entries(): AsyncGenerator<DownloadFile> {
    for (const id of ids) {
      signal.throwIfAborted();
      let file: ExportDownloadFile | null;
      try {
        file = await links.resolve(id);
      } catch (error) {
        fail(id, error);
        continue;
      }
      if (!file) {
        missingIds.push(id);
        continue;
      }
      const filename = unique(file.filename);
      found.set(id, { id, name: filename, author: file.author });
      yield { ...file, filename };
    }
    // Sam tekst zamiast wszystkich plików udawałby udaną paczkę.
    if (!wishesText || (downloaded === 0 && missingIds.length < ids.length)) {
      return;
    }
    try {
      wishes = await wishesText();
    } catch (error) {
      rethrowIfAborting(error);
      wishesFailed = true;
      return;
    }
    yield {
      id: WISHES_ID,
      filename: WISHES_FILE,
      url: "",
      mime: "text/plain",
      sizeBytes: wishes.blob.size,
      addedAt: Date.now(),
    };
  }

  async function open(file: DownloadFile): Promise<Response | null> {
    if (file.id === WISHES_ID) return new Response(wishes!.blob);
    let received = 0;
    const report = () => onBytes(completedBytes + received);
    const blob = await links.download(file.id, {
      signal,
      onAttempt: () => {
        received = 0;
        report();
      },
      onBytes: (bytes) => {
        received = Math.min(file.sizeBytes, received + bytes);
        report();
      },
    });
    if (!blob) {
      missingIds.push(file.id);
      return null;
    }
    downloaded++;
    failuresInRow = 0;
    completedBytes += file.sizeBytes;
    received = 0;
    report();
    return new Response(blob);
  }

  let addedIds: string[] = [];
  try {
    addedIds = await writeZip({
      files: entries(),
      name,
      target,
      signal,
      open,
      onFailed: (id, error) => {
        onBytes(completedBytes);
        fail(id, error);
      },
    });
  } catch (error) {
    // Przeszliśmy całą paczkę i nie ma czego zapisać.
    const empty =
      downloaded === 0 && failures.length + missingIds.length === ids.length;
    if (expired) throw expired;
    if (signal.aborted || !empty) throw error;
    // Zniknięcie wszystkich plików to nie błąd.
    if (!skipFailed && failures.length > 0) {
      throw failures.every((failure) => failure.damaged)
        ? new DamagedPackError()
        : error;
    }
  }
  return {
    addedIds: addedIds.filter((id) => id !== WISHES_ID),
    bytes: completedBytes,
    failures,
    missingIds,
    wishesFailed,
    wishesStamps: (wishes as WishesText | null)?.stamps ?? [],
  };
}
