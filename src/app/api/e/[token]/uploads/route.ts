import type { NextRequest } from "next/server";
import { createUpload, getUploadEvent } from "@/features/upload/server";
import { clientIp, hashNetwork } from "@/lib/api/network";
import { parseJsonBody } from "@/lib/api/request";
import { readUploaderHashSecret } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { createUploadSchema } from "@/lib/validation/media";

/** Rejestruje plik i zwraca adresy do wysyłki oryginału (i miniatury) prosto do storage. */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/e/[token]/uploads">,
) {
  const { token } = await ctx.params;
  const db = getDb();
  const event = await getUploadEvent(db, token);
  if (event instanceof Response) return event;

  const input = await parseJsonBody(request, createUploadSchema);
  if (input instanceof Response) return input;

  const uploaderHash = await hashNetwork(
    clientIp(request),
    event.id,
    readUploaderHashSecret(getEnv()),
  );
  const result = await createUpload(
    db,
    getStorage(),
    event,
    input,
    uploaderHash,
  );
  return result instanceof Response
    ? result
    : Response.json(result, { status: 201 });
}
