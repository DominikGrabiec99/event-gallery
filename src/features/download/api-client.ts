import { ID_LIST_MAX } from "@/lib/validation/common";
import { chunk } from "@/lib/async/collections";
import { apiPostJson } from "@/lib/api/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import { type DownloadResponse } from "@/lib/validation/download";
import { downloadLimits, parseEventLimits } from "@/lib/validation/limits";
import { ensureUniqueFilenames } from "./filename";

/** Linki do pobrania dla dowolnej liczby plików (w żądaniach po 100). */
export async function requestDownloadFiles(
  token: string,
  mediaIds: string[],
  guestId: string,
): Promise<DownloadResponse> {
  const result: DownloadResponse = {
    files: [],
    missingIds: [],
    // Zastępowane limitami z odpowiedzi serwera.
    limits: downloadLimits({ limits: parseEventLimits(null) }),
  };
  for (const ids of chunk(mediaIds, ID_LIST_MAX)) {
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
    result.limits = page.limits;
  }
  return { ...result, files: ensureUniqueFilenames(result.files) };
}
