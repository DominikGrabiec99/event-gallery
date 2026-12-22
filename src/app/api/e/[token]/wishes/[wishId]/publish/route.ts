import type { NextRequest } from "next/server";
import { resolveWishRequest } from "@/features/wishes/route-helpers";
import { publishWithoutAttachment } from "@/features/wishes/server";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { guestActionSchema } from "@/lib/validation/common";

/** Publikuje szkic bez załącznika (gdy plik się nie wysłał albo był odrzucony). */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/wishes/[wishId]/publish">,
) {
  const db = getDb();
  const route = await resolveWishRequest(
    db,
    request,
    ctx.params,
    guestActionSchema,
  );
  if (route instanceof Response) return route;
  const { event, wishId, input } = route;
  return publishWithoutAttachment(
    db,
    getStorage(),
    event,
    wishId,
    input.guestId,
  );
}
