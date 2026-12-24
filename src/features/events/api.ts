import { apiError } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { resolveRequestAccess } from "./access";
import { parseEventRef } from "./ref";

export function eventNotFound(): Response {
  return apiError(
    404,
    "EVENT_NOT_FOUND",
    "Ten link już nie działa. Organizator mógł zmienić link albo usunąć wydarzenie.",
  );
}

/** Token ze ścieżki API (bez sluga) albo null. */
export function apiToken(token: string): string | null {
  return parseEventRef(token) === token ? token : null;
}

/**
 * Wydarzenie z tokenu w ścieżce API gościa albo gotowa odpowiedź błędu
 * (404, a bez hasła wydarzenia 401). Każda trasa `/api/e/*` poza `access`
 * musi przez to przejść.
 */
export async function getApiEvent(
  db: Db,
  token: string,
): Promise<EventRecord | Response> {
  const validToken = apiToken(token);
  if (!validToken) return eventNotFound();
  const access = await resolveRequestAccess(db, validToken);
  switch (access.status) {
    case "missing":
      return eventNotFound();
    case "locked":
      return apiError(
        401,
        "PASSWORD_REQUIRED",
        "To wydarzenie jest chronione hasłem. Wpisz je, żeby kontynuować.",
      );
    case "open":
      return access.event;
  }
}
