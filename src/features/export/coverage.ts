/**
 * Czy pobrane w tej przeglądarce paczki i spisy obejmują to, co jest teraz
 * w wydarzeniu. Wspólne dla eksportu i usuwania wydarzenia.
 */
import type { ExportFile, SavedPack } from "@/lib/validation/export";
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
