/** Nagłówki odpowiedzi z plikiem, wspólne dla obu adapterów storage. */

export const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** Inline wyświetlamy tylko zdjęcia i filmy (bez SVG); resztę wymuszamy jako pobranie. */
export function isSafeInlineType(contentType: string): boolean {
  return (
    (contentType.startsWith("image/") || contentType.startsWith("video/")) &&
    !contentType.startsWith("image/svg")
  );
}

/** Content-Disposition z bezpieczną nazwą ASCII i pełną nazwą UTF-8 (RFC 6266). */
export function attachmentHeader(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export const FILE_CACHE_CONTROL = "private, max-age=3600";
