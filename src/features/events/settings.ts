import type { EventRecord } from "@/lib/db/schema";
import { formatWarsawInput } from "@/lib/format/date";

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
    maxVideoSeconds: String(event.maxVideoSeconds),
  };
}

export type SettingsValues = ReturnType<typeof toSettingsValues>;
