import { saveBlob } from "@/lib/browser/trigger-download";
import type { DownloadFile } from "@/lib/validation/download";

/**
 * Strumień ZIP (bez kompresji). Plik, którego `open` nie otworzy (null), jest
 * pomijany; gdy nie uda się żaden, strumień kończy się błędem zamiast pustą paczką.
 */
export async function createZipStream(
  files: Iterable<DownloadFile> | AsyncIterable<DownloadFile>,
  open: (file: DownloadFile) => Promise<Response | null>,
): Promise<ReadableStream<Uint8Array>> {
  // Import dopiero przy pobieraniu: biblioteka nie trafia do paczki galerii ani do SSR.
  const { makeZip } = await import("client-zip");
  async function* entries() {
    let added = 0;
    for await (const file of files) {
      const response = await open(file);
      if (!response?.body) continue;
      added++;
      yield {
        name: file.filename,
        lastModified: new Date(file.addedAt),
        size: file.sizeBytes,
        input: response.body,
      };
    }
    if (added === 0) throw new Error("Brak plików do spakowania.");
  }
  return makeZip(entries());
}

/**
 * Okno „Zapisz jako”, gdy przeglądarka je ma — wywołać od razu po kliknięciu.
 * `null` = zapis przez Blob, `"cancelled"` = gość zamknął okno.
 */
export async function pickSaveTarget(
  filename: string,
): Promise<FileSystemFileHandle | null | "cancelled"> {
  if (!window.showSaveFilePicker) return null;
  try {
    return await window.showSaveFilePicker({
      suggestedName: filename,
      types: [
        {
          description: "Archiwum ZIP",
          accept: { "application/zip": [".zip"] },
        },
      ],
    });
  } catch (error) {
    return (error as Error).name === "AbortError" ? "cancelled" : null;
  }
}

async function saveZip(
  stream: ReadableStream<Uint8Array>,
  filename: string,
  target: FileSystemFileHandle | null,
  signal: AbortSignal,
): Promise<void> {
  if (target) {
    await stream.pipeTo(await target.createWritable(), { signal });
    return;
  }
  const blob = await new Response(stream, {
    headers: { "content-type": "application/zip" },
  }).blob();
  signal.throwIfAborted();
  saveBlob(blob, filename);
}

/**
 * Pakuje i zapisuje archiwum; zwraca id dodanych plików. Błąd otwarcia pliku
 * trafia do `onFailed` (chyba że to anulowanie), a `null` z `open` go pomija.
 */
export async function writeZip({
  files,
  name,
  target,
  signal,
  open,
  onFailed,
}: {
  files: Iterable<DownloadFile> | AsyncIterable<DownloadFile>;
  name: string;
  target: FileSystemFileHandle | null;
  signal: AbortSignal;
  open: (file: DownloadFile) => Promise<Response | null>;
  /** Może rzucić, żeby przerwać całą paczkę. */
  onFailed: (id: string, error: unknown) => void;
}): Promise<string[]> {
  const added: string[] = [];
  const stream = await createZipStream(files, async (file) => {
    try {
      const response = await open(file);
      if (response) added.push(file.id);
      return response;
    } catch (error) {
      if (signal.aborted) throw error;
      onFailed(file.id, error);
      return null;
    }
  });
  await saveZip(stream, name, target, signal);
  return added;
}
