import {
  fetchFile,
  FileFetchError,
  readWholeFile,
} from "@/features/download/fetch-file";
import type {
  ExportDownloadFile,
  ExportLinksResponse,
} from "@/lib/validation/export";

/** Linki bierzemy małymi porcjami, tuż przed użyciem. */
const LINKS_BATCH = 20;
/** Starszą porcję pobieramy od nowa (presigned URL żyje 1 h). */
const LINKS_MAX_AGE_MS = 30 * 60 * 1000;

/** Linki do plików jednej paczki, w kolejności `ids`. */
export function createLinkSource({
  ids,
  request,
  now = Date.now,
}: {
  ids: readonly string[];
  request: (ids: string[]) => Promise<ExportLinksResponse>;
  now?: () => number;
}) {
  const cache = new Map<
    string,
    { file: ExportDownloadFile; issuedAt: number }
  >();

  /** null = pliku już nie ma (usunięty albo ukryty). */
  async function resolve(
    id: string,
    refresh = false,
  ): Promise<ExportDownloadFile | null> {
    const cached = cache.get(id);
    if (!refresh && cached && now() - cached.issuedAt < LINKS_MAX_AGE_MS) {
      return cached.file;
    }
    const start = ids.indexOf(id);
    const batch = refresh ? [id] : ids.slice(start, start + LINKS_BATCH);
    const issuedAt = now();
    const { files, missingIds } = await request(batch);
    for (const file of files) cache.set(file.id, { file, issuedAt });
    for (const missing of missingIds) cache.delete(missing);
    return cache.get(id)?.file ?? null;
  }

  /**
   * Cały plik w pamięci: zerwanie w środku ponawia go, zamiast psuć archiwum.
   * Po 403 jedno odświeżenie linku. `onAttempt` zeruje licznik bajtów próby.
   */
  async function download(
    id: string,
    options: {
      signal: AbortSignal;
      onAttempt: () => void;
      onBytes: (bytes: number) => void;
    },
  ): Promise<Blob | null> {
    const { signal, onAttempt, onBytes } = options;
    const attempt = (file: ExportDownloadFile) =>
      fetchFile(file.url, {
        signal,
        onBytes,
        read: (response) => {
          onAttempt();
          return readWholeFile(response, file.sizeBytes);
        },
      });
    const file = await resolve(id);
    if (!file) return null;
    try {
      return await attempt(file);
    } catch (error) {
      if (!(error instanceof FileFetchError) || error.status !== 403) {
        throw error;
      }
      const fresh = await resolve(id, true);
      return fresh && attempt(fresh);
    }
  }

  return { resolve: (id: string) => resolve(id), download };
}
