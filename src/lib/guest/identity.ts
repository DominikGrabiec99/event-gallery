/**
 * Tożsamość gościa bez logowania: losowe `guestId` i opcjonalne imię
 * w localStorage. Gdy storage jest niedostępny (tryb prywatny, blokada),
 * wartości żyją tylko w pamięci karty.
 */

import { randomUuid } from "@/lib/utils/uuid";

export const GUEST_NAME_MAX_LENGTH = 60;
/** Nagłówek z guestId w zapytaniach GET (zamiast parametru w adresie). */
export const GUEST_ID_HEADER = "x-guest-id";

const GUEST_ID_KEY = "event-gallery:guest-id";
const GUEST_NAME_KEY = "event-gallery:guest-name";
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    // Gdy zapis do storage się nie udał, wartość jest tylko w pamięci.
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Brak dostępu do storage — zostaje wartość w pamięci.
  }
}

export function getGuestId(): string {
  const existing = read(GUEST_ID_KEY);
  if (existing) return existing;
  const id = randomUuid();
  write(GUEST_ID_KEY, id);
  return id;
}

export function getGuestName(): string {
  return read(GUEST_NAME_KEY) ?? "";
}

export function setGuestName(name: string): void {
  write(GUEST_NAME_KEY, name.trim().slice(0, GUEST_NAME_MAX_LENGTH));
}
