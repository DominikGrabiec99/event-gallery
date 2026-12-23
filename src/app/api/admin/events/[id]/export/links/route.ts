import { exportRoute, listExportLinks } from "@/features/export/server";
import { parseJsonBody } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import { exportLinksSchema } from "@/lib/validation/export";

export const POST = exportRoute(async (event, request) => {
  const input = await parseJsonBody(request, exportLinksSchema);
  if (input instanceof Response) return input;
  return Response.json(
    await listExportLinks(getDb(), getStorage(), event, input),
  );
});
