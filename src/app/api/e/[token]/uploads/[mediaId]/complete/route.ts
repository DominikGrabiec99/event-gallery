import type { NextRequest } from "next/server";
import { completeUpload, getUploadEvent } from "@/features/upload/server";
import { apiError } from "@/lib/api/errors";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { completeUploadSchema } from "@/lib/validation/media";
import { idSchema } from "@/lib/validation/common";

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/uploads/[mediaId]/complete">,
) {
  const { token, mediaId } = await ctx.params;
  if (!idSchema.safeParse(mediaId).success) {
    return apiError(404, "MEDIA_NOT_FOUND", "Nie znaleziono wysyłanego pliku.");
  }
  const db = getDb();
  const event = await getUploadEvent(db, token);
  if (event instanceof Response) return event;

  const input = await parseJsonBody(request, completeUploadSchema);
  if (input instanceof Response) return input;

  const result = await completeUpload(
    db,
    getStorage(),
    event,
    mediaId,
    input.guestId,
  );
  return result instanceof Response ? result : Response.json(result);
}
