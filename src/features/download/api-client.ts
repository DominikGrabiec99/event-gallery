import { chunk } from "@/lib/async/collections";
import { apiPostJson } from "@/lib/api/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import {
  DOWNLOAD_MAX_IDS,
  type DownloadResponse,
} from "@/lib/validation/download";
import { ensureUniqueFilenames } from "./filename";

/** Linki do pobrania dla dowolnej liczby plików (w żądaniach po 100). */
export async function requestDownloadFiles(
  token: string,
  mediaIds: string[],
  guestId: string,
): Promise<DownloadResponse> {
  const result: DownloadResponse = { files: [], missingIds: [] };
  for (const ids of chunk(mediaIds, DOWNLOAD_MAX_IDS)) {
    const page = await apiPostJson<DownloadResponse>(
      `/api/e/${token}/downloads`,
      { mediaIds: ids },
      {
        headers: { [GUEST_ID_HEADER]: guestId },
        fallbackMessage: "Nie udało się przygotować plików do pobrania.",
      },
    );
    result.files.push(...page.files);
    result.missingIds.push(...page.missingIds);
  }
  return { ...result, files: ensureUniqueFilenames(result.files) };
}
