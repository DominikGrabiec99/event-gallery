/**
 * Linki do plików pobieranych partiami (gość i eksport). Presigned URL wygasa,
 * więc starsze pobieramy od nowa przed użyciem, a odrzucone raz odnawiamy.
 */
import { fetchFile, FileFetchError, readWholeFile } from "./fetch-file";

/** Linki bierzemy małymi porcjami, tuż przed użyciem. */
const LINKS_BATCH = 20;
/** Starszą porcję pobieramy od nowa (presigned URL działa min. 1 h). */
const LINKS_MAX_AGE_MS = 30 * 60 * 1000;

type LinkedFile = { id: string; url: string; sizeBytes: number };

type LinksResponse<T> = { files: T[]; missingIds: string[] };

/**
 * Wygasły link: 403, a gdy storage nie doda nagłówków CORS, przeglądarka widzi
 * tylko błąd sieci (status 0) — wtedy rozstrzyga wiek linku.
 */
function maybeExpired(error: unknown, ageMs: number): boolean {
  if (!(error instanceof FileFetchError)) return false;
  return (
    error.status === 403 || (error.status === 0 && ageMs >= LINKS_MAX_AGE_MS)
  );
}

export type LinkSource<T extends LinkedFile> = ReturnType<
  typeof createLinkSource<T>
>;

/** Linki do plików jednej paczki, w kolejności `ids`. */
export function createLinkSource<T extends LinkedFile>({
  ids,
  request,
  now = Date.now,
}: {
  ids: readonly string[];
  request: (ids: string[]) => Promise<LinksResponse<T>>;
  now?: () => number;
}) {
  const cache = new Map<string, { file: T; issuedAt: number }>();

  /** Zapamiętuje linki pobrane już gdzie indziej. */
  function seed(files: readonly T[], issuedAt: number) {
    for (const file of files) cache.set(file.id, { file, issuedAt });
  }

  async function link(id: string, refresh = false) {
    const cached = cache.get(id);
    if (!refresh && cached && now() - cached.issuedAt < LINKS_MAX_AGE_MS) {
      return cached;
    }
    const start = ids.indexOf(id);
    const batch = refresh ? [id] : ids.slice(start, start + LINKS_BATCH);
    const issuedAt = now();
    const { files, missingIds } = await request(batch);
    seed(files, issuedAt);
    for (const missing of missingIds) cache.delete(missing);
    return cache.get(id) ?? null;
  }

  /** null = pliku już nie ma (usunięty albo ukryty). */
  async function resolve(id: string): Promise<T | null> {
    return (await link(id))?.file ?? null;
  }

  /** Wykonuje `run` na aktualnym linku; po wygaśnięciu jeszcze raz na świeżym. */
  async function withLink<R>(
    id: string,
    run: (file: T) => Promise<R>,
  ): Promise<R | null> {
    const current = await link(id);
    if (!current) return null;
    try {
      return await run(current.file);
    } catch (error) {
      if (!maybeExpired(error, now() - current.issuedAt)) throw error;
      const fresh = await link(id, true);
      return fresh && run(fresh.file);
    }
  }

  /**
   * Cały plik w pamięci: zerwanie w środku ponawia go, zamiast psuć archiwum.
   * `onAttempt` zeruje licznik bajtów próby.
   */
  function download(
    id: string,
    options: {
      signal: AbortSignal;
      onAttempt?: () => void;
      onBytes?: (bytes: number) => void;
    },
  ): Promise<Blob | null> {
    const { signal, onAttempt, onBytes } = options;
    return withLink(id, (file) =>
      fetchFile(file.url, {
        signal,
        onBytes,
        read: (response) => {
          onAttempt?.();
          return readWholeFile(response, file.sizeBytes);
        },
      }),
    );
  }

  return { seed, resolve, withLink, download };
}
