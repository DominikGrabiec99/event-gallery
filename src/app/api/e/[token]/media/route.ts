import type { NextRequest } from "next/server";
import { getApiEvent } from "@/features/events/api";
import { listGallery } from "@/features/gallery/server";
import { apiError } from "@/lib/api/errors";
import { getDb } from "@/lib/db/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import { getStorage } from "@/lib/storage";
import { galleryQuerySchema } from "@/lib/validation/gallery";

/** Strona galerii: `?filter=all|video|mine&cursor=` albo `?since=` (nowe pliki); guestId w nagłówku. */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/media">,
) {
  const { token } = await ctx.params;
  const db = getDb();
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;

  const query = galleryQuerySchema.safeParse({
    ...Object.fromEntries(request.nextUrl.searchParams),
    guestId: request.headers.get(GUEST_ID_HEADER) ?? undefined,
  });
  if (!query.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Nieprawidłowe parametry galerii.",
    );
  }

  const page = await listGallery(db, getStorage(), event, query.data);
  return Response.json(page, { headers: { "cache-control": "no-store" } });
}
