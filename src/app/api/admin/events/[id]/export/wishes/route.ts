import { exportRoute, exportWishes } from "@/features/export/server";
import { parseSearchParams } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import {
  exportWishesQuerySchema,
  WISHES_STAMPS_HEADER,
} from "@/lib/validation/export";

export const GET = exportRoute(async (event, request) => {
  const query = parseSearchParams(request, exportWishesQuerySchema);
  if (query instanceof Response) return query;
  const { text, stamps } = await exportWishes(
    getDb(),
    event,
    query.unpublished === "1",
  );
  return new Response(text, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${event.slug}_wpisy.txt"`,
      [WISHES_STAMPS_HEADER]: stamps.join(","),
    },
  });
});
