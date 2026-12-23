import { z } from "zod";
import type { MediaRecord } from "@/lib/db/schema";
import { GUEST_NAME_MAX_LENGTH } from "@/lib/guest/identity";
import type { UploadTarget } from "@/lib/storage/types";
import { idSchema } from "./common";
import { MB, type UploadLimits } from "./limits";

/** Obsługiwane typy MIME i rozszerzenie pliku w storage. */
const MIME_TYPES = {
  "image/jpeg": { kind: "photo", ext: "jpg" },
  "image/png": { kind: "photo", ext: "png" },
  "image/webp": { kind: "photo", ext: "webp" },
  "image/heic": { kind: "photo", ext: "heic" },
  "image/heif": { kind: "photo", ext: "heif" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/quicktime": { kind: "video", ext: "mov" },
} as const satisfies Record<string, { kind: MediaRecord["kind"]; ext: string }>;

export type MediaMime = keyof typeof MIME_TYPES;
export const MEDIA_MIMES = Object.keys(MIME_TYPES) as [
  MediaMime,
  ...MediaMime[],
];

/** Rozszerzenie → MIME (z MIME_TYPES, plus „jpeg”), gdy przeglądarka nie poda typu. */
const EXTENSION_MIMES: Record<string, MediaMime> = {
  ...Object.fromEntries(
    MEDIA_MIMES.map((mime) => [MIME_TYPES[mime].ext, mime]),
  ),
  jpeg: "image/jpeg",
};

function isMediaMime(value: string): value is MediaMime {
  return value in MIME_TYPES;
}

/**
 * Typ MIME pliku z przeglądarki. Część telefonów (np. HEIC na Androidzie)
 * zwraca pusty `type`, więc wtedy patrzymy na rozszerzenie.
 */
export function resolveMime(file: {
  type: string;
  name: string;
}): MediaMime | null {
  const type = file.type.toLowerCase();
  if (isMediaMime(type)) return type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIMES[extension] ?? null;
}

export function mediaKind(mime: MediaMime): MediaRecord["kind"] {
  return MIME_TYPES[mime].kind;
}

export function mediaExtension(mime: MediaMime): string {
  return MIME_TYPES[mime].ext;
}

export type MediaCheckError = {
  code: "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE" | "VIDEO_TOO_LONG";
  message: string;
};

/** Odmowa przez limit wydarzenia, który organizator mógł właśnie zmienić. */
export function isFileLimitError(code: string | undefined): boolean {
  return code === "FILE_TOO_LARGE" || code === "VIDEO_TOO_LONG";
}

/** Wspólna walidacja pliku (przed wysłaniem w przeglądarce i w API). */
export function checkMediaFile(
  file: { mime: MediaMime | null; sizeBytes: number; durationS?: number },
  limits: UploadLimits,
): MediaCheckError | null {
  if (!file.mime) {
    return {
      code: "UNSUPPORTED_TYPE",
      message: "Ten format nie jest obsługiwany. Dodaj zdjęcie albo film.",
    };
  }
  const kind = mediaKind(file.mime);
  const maxMb = kind === "photo" ? limits.photoMb : limits.videoMb;
  if (file.sizeBytes > maxMb * MB) {
    return {
      code: "FILE_TOO_LARGE",
      message: `Plik jest za duży (maks. ${maxMb} MB).`,
    };
  }
  if (
    kind === "video" &&
    (file.durationS ?? 0) > limits.maxVideoSeconds + 0.5
  ) {
    return {
      code: "VIDEO_TOO_LONG",
      message: `Film jest za długi (maks. ${limits.maxVideoSeconds} s).`,
    };
  }
  return null;
}

export const createUploadSchema = z.object({
  mime: z.enum(MEDIA_MIMES),
  sizeBytes: z.int().positive(),
  durationS: z.number().nonnegative().optional(),
  width: z.int().positive().optional(),
  height: z.int().positive().optional(),
  guestId: idSchema,
  guestName: z.string().trim().max(GUEST_NAME_MAX_LENGTH).optional(),
  /** Rozmiar miniatury JPEG; brak = przeglądarka nie zrobiła miniatury. */
  thumbSizeBytes: z
    .int()
    .positive()
    .max(2 * MB)
    .optional(),
  /** Załącznik wpisu w księdze gości (wpis w stanie „draft” tego samego gościa). */
  wishId: idSchema.optional(),
  /** Stały identyfikator pliku z przeglądarki (ponowienia bez duplikatów). */
  clientUploadId: idSchema.optional(),
});

export type CreateUploadInput = z.infer<typeof createUploadSchema>;

export type UploadTargetsResponse =
  | {
      mediaId: string;
      done: false;
      original: UploadTarget;
      thumb: UploadTarget | null;
    }
  /** Plik jest już przyjęty: nie ma czego wysyłać. */
  | { mediaId: string; done: true };
