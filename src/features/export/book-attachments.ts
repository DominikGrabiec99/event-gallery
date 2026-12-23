import type { GalleryItem } from "@/lib/validation/gallery";

/** Załączniki wpisów księgi (wspólne dla strony i odświeżania linków). */
export function bookAttachments(
  entries: readonly { attachment: GalleryItem | null }[],
): GalleryItem[] {
  return entries.flatMap((entry) => entry.attachment ?? []);
}
