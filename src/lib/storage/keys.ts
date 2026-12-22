import { mediaExtension, type MediaMime } from "@/lib/validation/media";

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
