import { cache } from "react";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { resolveRequestAccess, type GuestAccess } from "./access";
import { parseEventRef } from "./ref";

/** Dostęp z linku gościa (`<slug>-<token>`); jedno zapytanie na żądanie (layout + strona). */
export const loadGuestEvent = cache(
  async (eventRef: string): Promise<GuestAccess> => {
    const token = parseEventRef(eventRef);
    return token ? resolveRequestAccess(getDb(), token) : { status: "missing" };
  },
);

/** Czy goście mogą teraz dodawać pliki. */
export function isUploadOpen(event: EventRecord, now = Date.now()): boolean {
  return (
    event.status === "active" &&
    (event.uploadClosesAt === null || event.uploadClosesAt > now)
  );
}
