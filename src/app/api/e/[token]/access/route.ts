import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { unlockEvent } from "@/features/events/access";
import { apiToken, eventNotFound } from "@/features/events/api";
import { ACCESS_MAX_AGE_S } from "@/features/events/password";
import { apiError } from "@/lib/api/errors";
import { clientIp } from "@/lib/api/network";
import { parseJsonBody } from "@/lib/api/request";
import { readUploaderHashSecret } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";
import { getDb } from "@/lib/db/client";
import { getAppOrigin } from "@/lib/http/origin";
import { accessRequestSchema } from "@/lib/validation/password";

async function grantAccess(request: NextRequest, token: string) {
  const validToken = apiToken(token);
  if (!validToken) return eventNotFound();
  const input = await parseJsonBody(request, accessRequestSchema);
  if (input instanceof Response) return input;

  const result = await unlockEvent(getDb(), validToken, {
    password: input.password,
    ip: clientIp(request),
    hashSecret: readUploaderHashSecret(getEnv()),
  });
  switch (result.status) {
    case "missing":
      return eventNotFound();
    case "rate_limited":
      return apiError(
        429,
        "RATE_LIMITED",
        "Za dużo nieudanych prób. Odczekaj kilkanaście minut i spróbuj ponownie.",
      );
    case "wrong_password":
      return apiError(
        401,
        "WRONG_PASSWORD",
        "Nieprawidłowe hasło.",
        "password",
      );
    case "granted":
      if (result.cookie) {
        (await cookies()).set(result.cookie.name, result.cookie.value, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: ACCESS_MAX_AGE_S,
          secure: (await getAppOrigin()).startsWith("https:"),
        });
      }
      return new Response(null, { status: 204 });
  }
}

/** Gość podaje hasło wydarzenia. Jedyna trasa gościa, która omija blokadę. */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/access">,
) {
  const { token } = await ctx.params;
  const response = await grantAccess(request, token);
  response.headers.set("cache-control", "no-store");
  return response;
}
