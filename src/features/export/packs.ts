import { splitIntoPacks } from "@/features/download/packs";
import type { ExportFile, LostFile, SavedPack } from "@/lib/validation/export";

export type ExportPack = {
  number: number;
  ids: string[];
  bytes: number;
  /** Zebrana z plików, których nie udało się dodać wcześniej. */
  missing: boolean;
  /** null = jeszcze nie pobrana. */
  saved: SavedPack | null;
};

const savedIds = (saved: readonly SavedPack[]) =>
  new Set(saved.flatMap((pack) => pack.ids));

/** Pliki z listy, których nie da się pobrać i nie ma w żadnej paczce. */
export function lostFiles(
  files: readonly ExportFile[],
  saved: readonly SavedPack[],
): LostFile[] {
  const assigned = savedIds(saved);
  const listed = new Set(files.map((file) => file.id));
  const lost = new Map(
    saved.flatMap((pack) => pack.lost).map((file) => [file.id, file]),
  );
  return [...lost.values()].filter(
    (file) => listed.has(file.id) && !assigned.has(file.id),
  );
}

/**
 * Pobrane paczki zostają bez zmian; reszta plików (najpierw nowe, potem
 * brakujące) dzieli się na paczki o wolnych numerach.
 */
export function planPacks(
  files: readonly ExportFile[],
  saved: readonly SavedPack[],
  maxBytes: number,
): ExportPack[] {
  const assigned = savedIds(saved);
  const lost = new Set(lostFiles(files, saved).map((file) => file.id));
  const failed = new Set(saved.flatMap((pack) => pack.failedIds));
  const remaining = files.filter(
    (file) => !assigned.has(file.id) && !lost.has(file.id),
  );
  const split = (missing: boolean) =>
    splitIntoPacks(
      remaining.filter((file) => failed.has(file.id) === missing),
      { maxFiles: Infinity, maxBytes },
    ).map((pack) => ({ files: pack, missing }));

  const taken = new Set(saved.map((pack) => pack.number));
  let number = 0;
  const pending = [...split(false), ...split(true)].map(
    ({ files: pack, missing }) => {
      number = freeNumber(taken, number);
      return {
        number,
        ids: pack.map((file) => file.id),
        bytes: pack.reduce((sum, file) => sum + file.sizeBytes, 0),
        missing,
        saved: null,
      };
    },
  );
  const done = saved.map((pack) => ({
    number: pack.number,
    ids: pack.ids,
    bytes: pack.bytes,
    missing: false,
    saved: pack,
  }));
  return [...done, ...pending].sort((a, b) => a.number - b.number);
}

/** Najmniejszy numer większy od `after`, którego nie ma w `taken`. */
function freeNumber(taken: ReadonlySet<number>, after = 0): number {
  let number = after + 1;
  while (taken.has(number)) number++;
  return number;
}

/**
 * Zapis po pobraniu: `again` zastępuje paczkę o tym numerze. Nowa paczka nie
 * nadpisuje innej, zapisanej w międzyczasie w drugiej karcie — dostaje wolny
 * numer. Gdy nic nie zostało (wszystkie pliki usunięte), paczka znika.
 */
export function recordPack(
  saved: readonly SavedPack[],
  pack: SavedPack,
  { again }: { again: boolean },
): { saved: SavedPack[]; number: number } {
  const sameNumber = saved.find((item) => item.number === pack.number);
  const ids = new Set(pack.ids);
  const sameFiles =
    sameNumber?.ids.length === ids.size &&
    sameNumber.ids.every((id) => ids.has(id));
  const taken = !again && sameNumber !== undefined && !sameFiles;
  const number = taken
    ? freeNumber(new Set(saved.map((item) => item.number)))
    : pack.number;
  const previous = taken ? undefined : sameNumber;
  const rest = saved.filter((item) => item !== previous);
  const failedIds = [
    ...new Set([...(previous?.failedIds ?? []), ...pack.failedIds]),
  ].filter((id) => !ids.has(id));
  const lost = [
    ...new Map(
      [...(previous?.lost ?? []), ...pack.lost].map((file) => [file.id, file]),
    ).values(),
  ].filter((file) => !ids.has(file.id));
  const record = { ...pack, number, failedIds, lost };
  return {
    saved:
      pack.ids.length || failedIds.length || lost.length
        ? [...rest, record]
        : rest,
    number,
  };
}
