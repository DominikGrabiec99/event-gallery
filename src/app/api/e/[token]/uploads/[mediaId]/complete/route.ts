import type { NextRequest } from "next/server";
import { resolveGuestMediaRequest } from "@/features/events/guest-media-request";
import { completeUpload } from "@/features/upload/server";
import { getStorage } from "@/lib/storage";

/**
 * Potwierdza wysyłkę. Działa także po zamknięciu wysyłania: rekord powstaje
 * tylko przy otwartym, więc kończymy pliki zarejestrowane wcześniej.
 */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/uploads/[mediaId]/complete">,
) {
  const route = await resolveGuestMediaRequest(request, ctx.params);
  if (route instanceof Response) return route;
  const { db, event, mediaId, guestId } = route;
  const result = await completeUpload(
    db,
    getStorage(),
    event,
    mediaId,
    guestId,
  );
  return result instanceof Response ? result : Response.json(result);
}
