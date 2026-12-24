import { apiFetch, ApiClientError, apiPostJson } from "@/lib/api/client";
import { isRetryableStatus, retryWithBackoff } from "@/lib/async/retry";
import { fetchFile } from "@/features/download/fetch-file";
import {
  WISHES_STAMPS_HEADER,
  type ExportFile,
  type ExportFilesPage,
  type ExportLinksResponse,
} from "@/lib/validation/export";

export const LIST_FAILED = "Nie udało się wczytać listy plików.";

const exportPath = (eventId: string) => `/api/admin/events/${eventId}/export`;

const unpublishedParam = (unpublished: boolean) =>
  unpublished ? { unpublished: "1" } : undefined;

/** Wszystkie pliki eksportu (kolejne strony listy) oraz skrót i liczba wpisów. */
export async function requestExportFiles(
  eventId: string,
  unpublished: boolean,
): Promise<{
  files: ExportFile[];
  wishesStamp: string;
  wishesCount: number;
}> {
  const files: ExportFile[] = [];
  let wishesStamp = "";
  let wishesCount = 0;
  let cursor: string | null = null;
  do {
    const search = new URLSearchParams(unpublishedParam(unpublished));
    if (cursor) search.set("cursor", cursor);
    const page: ExportFilesPage = await apiFetch<ExportFilesPage>(
      `${exportPath(eventId)}/files?${search}`,
      { fallbackMessage: LIST_FAILED },
    );
    files.push(...page.items);
    wishesStamp ||= page.wishesStamp ?? "";
    wishesCount ||= page.wishesCount ?? 0;
    cursor = page.nextCursor;
  } while (cursor);
  return { files, wishesStamp, wishesCount };
}

export function requestExportLinks(
  eventId: string,
  mediaIds: string[],
  includeUnpublished: boolean,
  signal: AbortSignal,
): Promise<ExportLinksResponse> {
  return retryWithBackoff(
    () =>
      apiPostJson<ExportLinksResponse>(
        `${exportPath(eventId)}/links`,
        { mediaIds, includeUnpublished },
        { fallbackMessage: "Nie udało się przygotować plików do pobrania." },
      ),
    {
      delaysMs: [1_000, 3_000],
      shouldRetry: (error) =>
        error instanceof ApiClientError && isRetryableStatus(error.status),
      signal,
    },
  );
}

export type WishesText = { blob: Blob; stamps: string[] };

/** Treść `wpisy.txt` (z BOM, dlatego jako Blob, a nie tekst). */
export function fetchWishesText(
  eventId: string,
  unpublished: boolean,
  signal: AbortSignal,
): Promise<WishesText> {
  const search = new URLSearchParams(unpublishedParam(unpublished));
  return fetchFile(`${exportPath(eventId)}/wishes?${search}`, {
    signal,
    read: async (response) => {
      // Np. strona logowania zamiast pliku.
      if (!response.headers.get("content-type")?.startsWith("text/plain")) {
        throw new Error("To nie jest spis wpisów.");
      }
      return {
        blob: await response.blob(),
        stamps: response.headers.get(WISHES_STAMPS_HEADER)?.split(",") ?? [],
      };
    },
  });
}
