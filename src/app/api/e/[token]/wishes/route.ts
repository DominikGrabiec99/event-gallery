import type { NextRequest } from "next/server";
import {
  createWish,
  getGuestbookEvent,
  listWishes,
} from "@/features/wishes/server";
import { apiError } from "@/lib/api/errors";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import { getStorage } from "@/lib/storage";
import { createWishSchema, wishesQuerySchema } from "@/lib/validation/wishes";

/** Wpisy księgi gości od najnowszych: `?cursor=` albo `?since=`; guestId w nagłówku. */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/wishes">,
) {
  const { token } = await ctx.params;
  const db = getDb();
  const event = await getGuestbookEvent(db, token, "read");
  if (event instanceof Response) return event;

  const query = wishesQuerySchema.safeParse({
    ...Object.fromEntries(request.nextUrl.searchParams),
    guestId: request.headers.get(GUEST_ID_HEADER) ?? undefined,
  });
  if (!query.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Nieprawidłowe parametry księgi gości.",
    );
  }
  const page = await listWishes(db, getStorage(), event, query.data);
  return Response.json(page, { headers: { "cache-control": "no-store" } });
}

/** Nowy wpis; z `withAttachment` czeka jako szkic na wysłanie pliku. */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/wishes">,
) {
  const { token } = await ctx.params;
  const db = getDb();
  const event = await getGuestbookEvent(db, token, "write");
  if (event instanceof Response) return event;

  const input = await parseJsonBody(request, createWishSchema);
  if (input instanceof Response) return input;

  const result = await createWish(db, event, input);
  return result instanceof Response
    ? result
    : Response.json(result, { status: 201 });
}
