/**
 * Niewysłany formularz wpisu, osobno dla wydarzenia: w localStorage, bo zapis
 * synchroniczny przetrwa nawet ubicie karty. Załącznik leży w kolejce wysyłek.
 */
import { readLocal, removeLocal, writeLocal } from "@/lib/browser/local-store";
import {
  wishDraftSchema,
  type WishDraft,
} from "@/lib/validation/upload-record";

const key = (eventId: string) => `event-gallery:wish:${eventId}`;

export function readWishDraft(eventId: string): WishDraft {
  try {
    const stored: unknown = JSON.parse(readLocal(key(eventId)) ?? "null");
    return wishDraftSchema.safeParse(stored).data ?? { body: "" };
  } catch {
    return { body: "" };
  }
}

export function saveWishDraft(eventId: string, changes: Partial<WishDraft>) {
  writeLocal(
    key(eventId),
    JSON.stringify({ ...readWishDraft(eventId), ...changes }),
  );
}

export function clearWishDraft(eventId: string) {
  removeLocal(key(eventId));
}

/**
 * Załącznik dotarł: formularz, którego nie zdążyliśmy wyczyścić (ubita karta),
 * nie może wrócić z prośbą o ten sam wpis.
 */
export function finishWishDraft(eventId: string, uploadId: string) {
  if (readWishDraft(eventId).attachment?.uploadId === uploadId) {
    clearWishDraft(eventId);
  }
}
