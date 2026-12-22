import type { z } from "zod";
import { parseJsonBody } from "@/lib/api/request";
import type { Db } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { idSchema } from "@/lib/validation/common";
import { getGuestbookEvent, wishNotFound } from "./server";

/**
 * Wspólne dla tras `/wishes/[wishId]`: poprawne id wpisu, wydarzenie z włączoną
 * księgą i zwalidowana treść żądania — albo gotowa odpowiedź błędu. Tryb „read”,
 * bo autor może poprawić lub usunąć wpis także po zamknięciu dodawania.
 */
export async function resolveWishRequest<T extends z.ZodType>(
  db: Db,
  request: Request,
  params: Promise<{ token: string; wishId: string }>,
  schema: T,
): Promise<
  { event: EventRecord; wishId: string; input: z.infer<T> } | Response
> {
  const { token, wishId } = await params;
  if (!idSchema.safeParse(wishId).success) return wishNotFound();
  const event = await getGuestbookEvent(db, token, "read");
  if (event instanceof Response) return event;
  const input = await parseJsonBody(request, schema);
  return input instanceof Response ? input : { event, wishId, input };
}
