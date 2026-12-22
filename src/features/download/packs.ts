export type PackLimits = { maxFiles: number; maxBytes: number };

const MB = 1024 * 1024;

export const PACK_LIMITS = {
  // Arkusz udostępniania (zwłaszcza iOS) źle znosi duże paczki, a pliki siedzą w pamięci.
  share: { maxFiles: 15, maxBytes: 300 * MB },
  zip: { maxFiles: Infinity, maxBytes: 2048 * MB },
  anchor: { maxFiles: Infinity, maxBytes: Infinity },
} as const satisfies Record<string, PackLimits>;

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
