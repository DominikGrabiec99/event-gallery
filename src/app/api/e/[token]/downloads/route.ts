import type { NextRequest } from "next/server";
import { listDownloadFiles } from "@/features/download/server";
import { getApiEvent } from "@/features/events/api";
import { apiError } from "@/lib/api/errors";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import { getStorage } from "@/lib/storage";
import { idSchema } from "@/lib/validation/common";
import { downloadRequestSchema } from "@/lib/validation/download";

/** Linki do pobrania zaznaczonych plików; guestId w nagłówku (własne pliki przed akceptacją). */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/downloads">,
) {
  const { token } = await ctx.params;
  const db = getDb();
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;
  // Ukrywa ułatwione pobieranie; nie chroni przed kopiowaniem z podglądu.
  if (!event.allowDownload) {
    return apiError(
      403,
      "DOWNLOAD_DISABLED",
      "Organizator wyłączył pobieranie plików.",
    );
  }

  const input = await parseJsonBody(request, downloadRequestSchema);
  if (input instanceof Response) return input;

  const guestId = idSchema.safeParse(request.headers.get(GUEST_ID_HEADER)).data;
  const result = await listDownloadFiles(db, getStorage(), event, {
    mediaIds: input.mediaIds,
    guestId,
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
