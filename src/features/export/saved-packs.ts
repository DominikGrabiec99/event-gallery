import type { z } from "zod";
import {
  savedPacksSchema,
  wishesStampsSchema,
  type SavedPack,
} from "@/lib/validation/export";

type PackStorage = Pick<Storage, "getItem" | "setItem">;

const packsKey = (eventId: string) => `eg_export_${eventId}`;
const stampsKey = (eventId: string) => `eg_export_wishes_${eventId}`;
/** Ile ostatnich skrótów pobranych spisów pamiętamy. */
const STAMPS_KEPT = 20;

/** Czy zmiana `localStorage` (null = wyczyszczony) dotyczy tego eksportu. */
export function isExportKey(eventId: string, key: string | null): boolean {
  return key === null || [packsKey(eventId), stampsKey(eventId)].includes(key);
}

/** Uszkodzony albo niedostępny zapis = brak danych. */
function read<T>(
  key: string,
  schema: z.ZodType<T[]>,
  storage?: PackStorage,
): T[] {
  try {
    const raw = (storage ?? localStorage).getItem(key);
    return schema.parse(JSON.parse(raw ?? "[]"));
  } catch {
    return [];
  }
}

function write(key: string, value: unknown, storage?: PackStorage): void {
  try {
    (storage ?? localStorage).setItem(key, JSON.stringify(value));
  } catch {
    // Pełny albo zablokowany localStorage: stan zostaje tylko na tej stronie.
  }
}

/** Pobrane paczki z tej przeglądarki. */
export function readSavedPacks(
  eventId: string,
  storage?: PackStorage,
): SavedPack[] {
  return read(packsKey(eventId), savedPacksSchema, storage);
}

export function writeSavedPacks(
  eventId: string,
  packs: SavedPack[],
  storage?: PackStorage,
): void {
  write(packsKey(eventId), packs, storage);
}

/** Skróty spisów wpisów, które zostały już pobrane. */
export function readWishesStamps(
  eventId: string,
  storage?: PackStorage,
): string[] {
  return read(stampsKey(eventId), wishesStampsSchema, storage);
}

/** Dopisuje skróty pobranego spisu i zwraca całą listę. */
export function addWishesStamps(
  eventId: string,
  stamps: string[],
  storage?: PackStorage,
): string[] {
  const all = [
    ...new Set([...readWishesStamps(eventId, storage), ...stamps]),
  ].slice(-STAMPS_KEPT);
  write(stampsKey(eventId), all, storage);
  return all;
}

/** Po usunięciu wydarzenia: pamięć o paczkach i spisach nie ma już sensu. */
export function clearSavedPacks(
  eventId: string,
  storage?: Pick<Storage, "removeItem">,
): void {
  try {
    for (const key of [packsKey(eventId), stampsKey(eventId)]) {
      (storage ?? localStorage).removeItem(key);
    }
  } catch {
    // Zablokowany localStorage: nie ma też czego usuwać.
  }
}
