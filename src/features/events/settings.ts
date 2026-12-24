import type { EventRecord } from "@/lib/db/schema";
import { formatWarsawInput } from "@/lib/format/date";
import { LIMIT_NAMES, type LimitName } from "@/lib/validation/limits";

/** Wartości pól limitów (tekst, jak w polach formularza). */
function toLimitValues(event: EventRecord) {
  const limits = { ...event.limits, maxVideoSeconds: event.maxVideoSeconds };
  return Object.fromEntries(
    LIMIT_NAMES.map((name) => [name, String(limits[name])]),
  ) as Record<LimitName, string>;
}

/** Wartości pól formularza ustawień (bez reszty rekordu wydarzenia). */
export function toSettingsValues(event: EventRecord) {
  return {
    name: event.name,
    type: event.type,
    eventDate: event.eventDate ?? "",
    status: event.status,
    uploadClosesAt:
      event.uploadClosesAt === null
        ? ""
        : formatWarsawInput(event.uploadClosesAt),
    allowDownload: event.allowDownload,
    requireApproval: event.requireApproval,
    showAuthor: event.showAuthor,
    guestbookEnabled: event.guestbookEnabled,
    retentionMonths: String(event.retentionMonths),
    organizerContact: event.organizerContact ?? "",
    ...toLimitValues(event),
  };
}

export type SettingsValues = ReturnType<typeof toSettingsValues>;
