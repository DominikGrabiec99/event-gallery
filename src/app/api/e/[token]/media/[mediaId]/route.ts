import type { NextRequest } from "next/server";
import { getApiEvent } from "@/features/events/api";
import { deleteOwnMedia } from "@/features/gallery/server";
import { mediaNotFound } from "@/lib/api/errors";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { idSchema } from "@/lib/validation/common";
import { deleteMediaSchema } from "@/lib/validation/gallery";

/** Gość usuwa własny plik (rozpoznawany po guestId z jego przeglądarki). */
export async function DELETE(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/media/[mediaId]">,
) {
  const { token, mediaId } = await ctx.params;
  if (!idSchema.safeParse(mediaId).success) {
    return mediaNotFound();
  }
  const db = getDb();
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;

  const input = await parseJsonBody(request, deleteMediaSchema);
  if (input instanceof Response) return input;

  return deleteOwnMedia(db, getStorage(), event, mediaId, input.guestId);
}
