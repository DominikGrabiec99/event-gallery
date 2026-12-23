import { mediaNotFound } from "@/lib/api/errors";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { guestActionSchema, idSchema } from "@/lib/validation/common";
import { getApiEvent } from "./api";

/**
 * Wspólne dla akcji gościa na własnym pliku: poprawne id, wydarzenie z tokenu
 * i guestId z treści żądania — albo gotowa odpowiedź błędu.
 */
export async function resolveGuestMediaRequest(
  request: Request,
  params: Promise<{ token: string; mediaId: string }>,
) {
  const { token, mediaId } = await params;
  if (!idSchema.safeParse(mediaId).success) return mediaNotFound();
  const db = getDb();
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;
  const input = await parseJsonBody(request, guestActionSchema);
  return input instanceof Response
    ? input
    : { db, event, mediaId, guestId: input.guestId };
}
