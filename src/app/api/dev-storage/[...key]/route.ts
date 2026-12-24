import type { NextRequest } from "next/server";
import { getLocalBucket } from "@/lib/storage";
import {
  handleDevStorageGet,
  handleDevStoragePut,
} from "@/lib/storage/dev-storage-handlers";

// Lokalny zamiennik presigned URL-i. Poza APP_ENV=local, przy STORAGE_DRIVER=r2
// i pod publicznym adresem zwraca 404.

export async function PUT(
  request: NextRequest,
  ctx: RouteContext<"/api/dev-storage/[...key]">,
) {
  const { key } = await ctx.params;
  return handleDevStoragePut(
    getLocalBucket(request.headers.get("host")),
    key,
    request,
  );
}

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/dev-storage/[...key]">,
) {
  const { key } = await ctx.params;
  return handleDevStorageGet(
    getLocalBucket(request.headers.get("host")),
    key,
    request,
  );
}
