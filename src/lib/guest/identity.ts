/**
 * Tożsamość gościa bez logowania: losowe `guestId` i opcjonalne imię
 * w localStorage. Gdy storage jest niedostępny (tryb prywatny, blokada),
 * wartości żyją tylko w pamięci karty.
 */

import { readLocal, writeLocal } from "@/lib/browser/local-store";
import { randomUuid } from "@/lib/utils/uuid";

export const GUEST_NAME_MAX_LENGTH = 60;
/** Nagłówek z guestId w zapytaniach GET (zamiast parametru w adresie). */
export const GUEST_ID_HEADER = "x-guest-id";

const GUEST_ID_KEY = "event-gallery:guest-id";
const GUEST_NAME_KEY = "event-gallery:guest-name";
export function getGuestId(): string {
  const existing = readLocal(GUEST_ID_KEY);
  if (existing) return existing;
  const id = randomUuid();
  writeLocal(GUEST_ID_KEY, id);
  return id;
}

export function getGuestName(): string {
  return readLocal(GUEST_NAME_KEY) ?? "";
}

export function setGuestName(name: string): void {
  writeLocal(GUEST_NAME_KEY, name.trim().slice(0, GUEST_NAME_MAX_LENGTH));
}
