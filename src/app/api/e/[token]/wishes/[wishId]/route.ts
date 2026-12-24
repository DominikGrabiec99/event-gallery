import type { NextRequest } from "next/server";
import { resolveWishRequest } from "@/features/wishes/route-helpers";
import {
  deleteWish,
  getGuestbookEvent,
  getVisibleWish,
  updateWish,
  wishNotFound,
} from "@/features/wishes/server";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { guestActionSchema } from "@/lib/validation/common";
import { updateWishSchema } from "@/lib/validation/wishes";

type Context = RouteContext<"/api/e/[token]/wishes/[wishId]">;

/** Jeden widoczny wpis ze świeżymi linkami (strona z kodu QR). */
export async function GET(_request: NextRequest, ctx: Context) {
  const { token, wishId } = await ctx.params;
  const db = getDb();
  const event = await getGuestbookEvent(db, token, "read");
  if (event instanceof Response) return event;
  const wish = await getVisibleWish(db, getStorage(), event, wishId);
  if (!wish) return wishNotFound();
  return Response.json(wish, { headers: { "cache-control": "no-store" } });
}

/** Autor poprawia treść wpisu (do 15 min od dodania). */
export async function PATCH(request: NextRequest, ctx: Context) {
  const db = getDb();
  const route = await resolveWishRequest(
    db,
    request,
    ctx.params,
    updateWishSchema,
  );
  if (route instanceof Response) return route;
  return updateWish(db, route.event, route.wishId, route.input);
}

/** Autor usuwa wpis razem z załącznikiem (do 15 min od dodania). */
export async function DELETE(request: NextRequest, ctx: Context) {
  const db = getDb();
  const route = await resolveWishRequest(
    db,
    request,
    ctx.params,
    guestActionSchema,
  );
  if (route instanceof Response) return route;
  return deleteWish(
    db,
    getStorage(),
    route.event,
    route.wishId,
    route.input.guestId,
  );
}
