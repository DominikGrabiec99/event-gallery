import { apiError } from "@/lib/api/errors";
import { LIMITS, MB } from "@/lib/validation/limits";
import { storageKeySchema } from "@/lib/validation/storage";
import type { StorageBucket } from "./types";

/**
 * Limit tylko dla lokalnego developmentu: największy, jaki da się ustawić
 * w wydarzeniu. Limity wydarzenia sprawdza rejestracja uploadu.
 */
const DEV_MAX_UPLOAD_BYTES = LIMITS.videoMb.max * MB;
/** Większe pliki zapisujemy w częściach (R2 wymaga co najmniej 5 MB na część). */
const DEV_PART_BYTES = 50 * MB;
const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** Inline wyświetlamy tylko zdjęcia i filmy (bez SVG); resztę wymuszamy jako pobranie. */
function isSafeInlineType(contentType: string): boolean {
  return (
    (contentType.startsWith("image/") || contentType.startsWith("video/")) &&
    !contentType.startsWith("image/svg")
  );
}

type KeyHandler = (
  bucket: StorageBucket,
  key: string,
  request: Request,
) => Promise<Response>;

function notFound(): Response {
  return apiError(404, "NOT_FOUND", "Nie znaleziono pliku.");
}

/**
 * Wspólna obsługa: 404 gdy lokalny storage jest wyłączony,
 * 400 gdy ścieżka nie jest poprawnym kluczem.
 */
function devStorageHandler(handler: KeyHandler) {
  return async (
    bucket: StorageBucket | null,
    segments: string[],
    request: Request,
  ): Promise<Response> => {
    if (!bucket) return notFound();
    const parsed = storageKeySchema.safeParse(segments.join("/"));
    if (!parsed.success) {
      return apiError(400, "INVALID_KEY", "Nieprawidłowa ścieżka pliku.");
    }
    return handler(bucket, parsed.data, request);
  };
}

/**
 * Zapis w lokalnym buckecie. W `next dev` binding R2 jest za proxy Wranglera,
 * które bufor zamienia w napis i pada od ok. 380 MB — stąd części.
 */
async function store(
  bucket: StorageBucket,
  key: string,
  body: Blob,
  contentType: string,
): Promise<void> {
  const options = { httpMetadata: { contentType } };
  if (body.size <= DEV_PART_BYTES) {
    await bucket.put(key, await body.arrayBuffer(), options);
    return;
  }
  const upload = await bucket.createMultipartUpload(key, options);
  try {
    const parts = [];
    for (let start = 0; start < body.size; start += DEV_PART_BYTES) {
      const part = body.slice(start, start + DEV_PART_BYTES);
      parts.push(
        await upload.uploadPart(parts.length + 1, await part.arrayBuffer()),
      );
    }
    await upload.complete(parts);
  } catch (error) {
    // Niedokończone części nie mogą zostać w buckecie; liczy się pierwszy błąd.
    await upload.abort().catch(() => {});
    throw error;
  }
}

/** Content-Disposition z bezpieczną nazwą ASCII i pełną nazwą UTF-8 (RFC 6266). */
function attachmentHeader(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export const handleDevStoragePut = devStorageHandler(
  async (bucket, key, request) => {
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > DEV_MAX_UPLOAD_BYTES) {
      return apiError(413, "FILE_TOO_LARGE", "Plik jest za duży.");
    }

    const body = await request.blob();
    if (body.size === 0) {
      return apiError(400, "EMPTY_FILE", "Plik jest pusty.");
    }
    if (body.size > DEV_MAX_UPLOAD_BYTES) {
      return apiError(413, "FILE_TOO_LARGE", "Plik jest za duży.");
    }

    const contentType =
      request.headers.get("content-type") ?? DEFAULT_CONTENT_TYPE;
    await store(bucket, key, body, contentType);
    return new Response(null, { status: 200 });
  },
);

export const handleDevStorageGet = devStorageHandler(
  async (bucket, key, request) => {
    const object = await bucket.get(key);
    if (!object) return notFound();

    const contentType =
      object.httpMetadata?.contentType ?? DEFAULT_CONTENT_TYPE;
    const headers = new Headers({
      "content-type": contentType,
      "content-length": String(object.size),
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    });
    const filename =
      new URL(request.url).searchParams.get("download") ??
      (isSafeInlineType(contentType) ? null : (key.split("/").pop() ?? key));
    if (filename) {
      headers.set("content-disposition", attachmentHeader(filename));
    }
    return new Response(object.body, { status: 200, headers });
  },
);
