import type { NextRequest } from "next/server";
import { getLocalBucket } from "@/lib/storage";
import {
  handleDevStorageGet,
  handleDevStoragePut,
} from "@/lib/storage/dev-storage-handlers";

// Lokalny zamiennik presigned URL-i. Gdy STORAGE_DRIVER != "local", zwraca 404.

export async function PUT(
  request: NextRequest,
  ctx: RouteContext<"/api/dev-storage/[...key]">,
) {
  const { key } = await ctx.params;
  return handleDevStoragePut(getLocalBucket(), key, request);
}

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/dev-storage/[...key]">,
) {
  const { key } = await ctx.params;
  return handleDevStorageGet(getLocalBucket(), key, request);
}
