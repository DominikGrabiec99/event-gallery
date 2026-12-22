import { formatFileTimestamp } from "@/lib/format/date";
import { toAsciiSlug } from "@/lib/format/slug";

const AUTHOR_MAX_LENGTH = 24;

/** `2028-06-17_21-14-05_ania_1a2b3c4d.jpg`; bez autora, gdy go nie pokazujemy. */
export function downloadFilename(file: {
  id: string;
  publishedAt: number;
  authorName: string | null;
  extension: string;
}): string {
  const parts = [
    formatFileTimestamp(file.publishedAt),
    toAsciiSlug(file.authorName ?? "", AUTHOR_MAX_LENGTH),
    file.id.slice(0, 8),
  ];
  return `${parts.filter(Boolean).join("_")}.${file.extension}`;
}

/** Powtórzone nazwy dostają przyrostek -2, -3 (przed rozszerzeniem). */
export function ensureUniqueFilenames<T extends { filename: string }>(
  files: readonly T[],
): T[] {
  const used = new Set<string>();
  return files.map((file) => {
    const dot = file.filename.lastIndexOf(".");
    const base = dot < 0 ? file.filename : file.filename.slice(0, dot);
    const extension = dot < 0 ? "" : file.filename.slice(dot);
    let filename = file.filename;
    for (let number = 2; used.has(filename); number++) {
      filename = `${base}-${number}${extension}`;
    }
    used.add(filename);
    return { ...file, filename };
  });
}

/** `<slug>_<data>[_brakujace][_cz2].zip`. */
export function zipArchiveName(
  eventSlug: string,
  timestampMs: number,
  { part, missing }: { part?: number; missing?: boolean } = {},
): string {
  const date = formatFileTimestamp(timestampMs).slice(0, 10);
  const suffix = `${missing ? "_brakujace" : ""}${part ? `_cz${part}` : ""}`;
  return `${eventSlug}_${date}${suffix}.zip`;
}
