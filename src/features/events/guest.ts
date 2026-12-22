import { cache } from "react";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { getEventByToken } from "./queries";
import { parseEventRef } from "./ref";

/** Wydarzenie z linku gościa (`<slug>-<token>`); jedno zapytanie na żądanie (layout + strona). */
export const loadGuestEvent = cache(
  async (eventRef: string): Promise<EventRecord | null> => {
    const token = parseEventRef(eventRef);
    return token ? getEventByToken(getDb(), token) : null;
  },
);

/** Czy goście mogą teraz dodawać pliki. */
export function isUploadOpen(event: EventRecord, now = Date.now()): boolean {
  return (
    event.status === "active" &&
    (event.uploadClosesAt === null || event.uploadClosesAt > now)
  );
}
