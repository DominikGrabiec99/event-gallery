import { apiError } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { getEventByToken } from "./queries";
import { parseEventRef } from "./ref";

/** Wydarzenie z tokenu w ścieżce API gościa albo gotowa odpowiedź 404. */
export async function getApiEvent(
  db: Db,
  token: string,
): Promise<EventRecord | Response> {
  const validToken = parseEventRef(token) === token ? token : null;
  const event = validToken ? await getEventByToken(db, validToken) : null;
  return (
    event ?? apiError(404, "EVENT_NOT_FOUND", "Ten link jest nieaktualny.")
  );
}
