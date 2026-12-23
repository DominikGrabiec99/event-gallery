import type { NextRequest } from "next/server";
import { resolveGuestMediaRequest } from "@/features/events/guest-media-request";
import { deleteOwnMedia } from "@/features/gallery/server";
import { getStorage } from "@/lib/storage";

/** Gość usuwa własny plik (rozpoznawany po guestId z jego przeglądarki). */
export async function DELETE(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/media/[mediaId]">,
) {
  const route = await resolveGuestMediaRequest(request, ctx.params);
  if (route instanceof Response) return route;
  const { db, event, mediaId, guestId } = route;
  return deleteOwnMedia(db, getStorage(), event, mediaId, guestId);
}
