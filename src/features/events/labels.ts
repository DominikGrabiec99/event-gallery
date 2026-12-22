import type { EventRecord } from "@/lib/db/schema";
import { formatEventDate } from "@/lib/format/date";

export const EVENT_TYPE_LABELS: Record<EventRecord["type"], string> = {
  wedding: "Wesele",
  birthday: "Urodziny",
  christening: "Chrzciny",
  corporate: "Firmowe",
  other: "Inne",
};

export const EVENT_STATUS_LABELS: Record<EventRecord["status"], string> = {
  draft: "Szkic",
  active: "Aktywne",
  closed: "Zakończone",
};

/** „Wesele · 17 czerwca 2028” (data tylko, jeśli jest ustawiona). */
export function formatEventMeta(
  event: Pick<EventRecord, "type" | "eventDate">,
): string {
  const type = EVENT_TYPE_LABELS[event.type];
  return event.eventDate
    ? `${type} · ${formatEventDate(event.eventDate)}`
    : type;
}

/** Nagłówek nad nazwą wydarzenia na stronach gościa. */
export function guestGalleryLabel(type: EventRecord["type"]): string {
  return type === "wedding" ? "Galeria weselna" : "Galeria wydarzenia";
}
