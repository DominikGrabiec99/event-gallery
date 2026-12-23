import type { NextRequest } from "next/server";
import { getApiEvent } from "@/features/events/api";
import { getDb } from "@/lib/db/client";
import { guestLimits } from "@/lib/validation/limits";

/** Aktualne limity plików i wpisów dla otwartej karty gościa. */
export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/limits">,
) {
  const { token } = await ctx.params;
  const event = await getApiEvent(getDb(), token);
  if (event instanceof Response) return event;
  return Response.json(guestLimits(event), {
    headers: { "cache-control": "no-store" },
  });
}
