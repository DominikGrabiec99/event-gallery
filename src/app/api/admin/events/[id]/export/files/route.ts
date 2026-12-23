import {
  exportRoute,
  listExportFiles,
  wishesStamp,
} from "@/features/export/server";
import { parseSearchParams } from "@/lib/api/request";
import { getDb } from "@/lib/db/client";
import { exportFilesQuerySchema } from "@/lib/validation/export";

export const GET = exportRoute(async (event, request) => {
  const query = parseSearchParams(request, exportFilesQuerySchema);
  if (query instanceof Response) return query;
  const db = getDb();
  const unpublished = query.unpublished === "1";
  // Stan wpisów z chwili wczytania listy; późniejsze zmiany po odświeżeniu.
  const stamp = query.cursor
    ? undefined
    : await wishesStamp(db, event, unpublished);
  const page = await listExportFiles(db, event, {
    unpublished,
    cursor: query.cursor,
  });
  return Response.json({ ...page, wishesStamp: stamp });
});
