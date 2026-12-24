import { idSchema } from "@/lib/validation/common";
import { mediaExtension, type MediaMime } from "@/lib/validation/media";

/**
 * Prefiks wszystkich plików wydarzenia. Rzuca dla czegokolwiek poza id, żeby
 * usuwanie po prefiksie nie objęło cudzych plików.
 */
export function eventPrefix(eventId: string): string {
  return `events/${idSchema.parse(eventId)}/`;
}

/** Klucze obiektów zgodne z CLAUDE.md. */
export function originalKey(
  eventId: string,
  mediaId: string,
  mime: MediaMime,
): string {
  return `events/${eventId}/originals/${mediaId}.${mediaExtension(mime)}`;
}

export function thumbKey(eventId: string, mediaId: string): string {
  return `events/${eventId}/thumbs/${mediaId}.jpg`;
}

/** JPEG, bo Safari na starszych iPhone’ach nie koduje WebP z canvas. */
export const THUMB_MIME = "image/jpeg";

/**
 * Wszystkie obiekty storage pliku. Miniatura zawsze, bo `thumbKey` zapisuje
 * dopiero potwierdzenie, a plik mógł dotrzeć wcześniej.
 */
export function mediaObjectKeys(record: {
  id: string;
  eventId: string;
  originalKey: string;
  thumbKey: string | null;
}): string[] {
  const keys = [record.originalKey, thumbKey(record.eventId, record.id)];
  if (record.thumbKey) keys.push(record.thumbKey);
  return [...new Set(keys)];
}
