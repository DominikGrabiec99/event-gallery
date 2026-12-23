import { MB, type DownloadLimits } from "@/lib/validation/limits";
import type { DownloadMode } from "./capabilities";

export type PackLimits = { maxFiles: number; maxBytes: number };

/** Limity paczek dla sposobu zapisu; wartości pochodzą z ustawień wydarzenia. */
export function packLimits(
  mode: DownloadMode,
  { sharePackFiles, sharePackMb, zipPackMb }: DownloadLimits,
): PackLimits {
  switch (mode) {
    case "share":
      // Pliki siedzą w pamięci telefonu, a arkusz udostępniania źle znosi duże paczki.
      return { maxFiles: sharePackFiles, maxBytes: sharePackMb * MB };
    case "zip":
      return { maxFiles: Infinity, maxBytes: zipPackMb * MB };
    case "anchor":
      return { maxFiles: Infinity, maxBytes: Infinity };
  }
}

/** Dzieli pliki na paczki z zachowaniem kolejności; plik ponad limit idzie sam. */
export function splitIntoPacks<T extends { sizeBytes: number }>(
  files: readonly T[],
  { maxFiles, maxBytes }: PackLimits,
): T[][] {
  const packs: T[][] = [];
  let bytes = 0;
  for (const file of files) {
    const pack = packs.at(-1);
    if (pack && pack.length < maxFiles && bytes + file.sizeBytes <= maxBytes) {
      pack.push(file);
      bytes += file.sizeBytes;
    } else {
      packs.push([file]);
      bytes = file.sizeBytes;
    }
  }
  return packs;
}
