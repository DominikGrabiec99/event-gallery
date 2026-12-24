/**
 * Czy pobrane w tej przeglądarce paczki i spisy obejmują to, co jest teraz
 * w wydarzeniu. Wspólne dla eksportu i usuwania wydarzenia.
 */
import { formatFileCount, pluralPl } from "@/lib/format/plural";
import type {
  ExportFile,
  OutsideExport,
  SavedPack,
} from "@/lib/validation/export";
import type { ExportState } from "./state";

/** Ile plików z listy nie ma w żadnej paczce (także tych „nie do pobrania”). */
export function missingFiles(
  files: readonly ExportFile[],
  saved: readonly SavedPack[],
): number {
  const packed = new Set(saved.flatMap((pack) => pack.ids));
  return files.filter((file) => !packed.has(file.id)).length;
}

/** Bez okna zapisu przeglądarka nie potwierdza, że paczka jest na dysku. */
export function hasUnconfirmedPack(saved: readonly SavedPack[]): boolean {
  return saved.some((pack) => pack.ids.length > 0 && !pack.confirmed);
}

/**
 * Stan spisu wpisów. `expected` = powinien już być pobrany, więc jego brak
 * to problem (`missing`).
 */
export function wishesCoverage(
  { current, downloaded }: ExportState["wishes"],
  expected: boolean,
): "current" | "missing" | "outdated" {
  if (downloaded.includes(current)) return "current";
  if (downloaded.length > 0) return "outdated";
  return expected ? "missing" : "current";
}

export function hasOutsideExport({ files, drafts }: OutsideExport): boolean {
  return files > 0 || drafts > 0;
}

/** „1 plik, 2 niedokończone życzenia” — to, czego nie ma w żadnej paczce. */
export function describeOutsideExport({
  files,
  drafts,
}: OutsideExport): string {
  const wishes = pluralPl(drafts, [
    "niedokończone życzenie",
    "niedokończone życzenia",
    "niedokończonych życzeń",
  ]);
  return [
    files > 0 && formatFileCount(files),
    drafts > 0 && `${drafts} ${wishes}`,
  ]
    .filter(Boolean)
    .join(", ");
}
