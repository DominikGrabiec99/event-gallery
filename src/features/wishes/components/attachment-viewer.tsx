"use client";

import { MediaViewer } from "@/features/gallery/components/media-viewer";
import type { GalleryItem } from "@/lib/validation/gallery";

/** Podgląd jednego załącznika wpisu (bez nawigacji i usuwania). */
export function AttachmentViewer({
  attachment,
  onClose,
  onRetry,
}: {
  attachment: GalleryItem;
  onClose: () => void;
  onRetry: () => void | Promise<void>;
}) {
  return (
    <MediaViewer
      items={[attachment]}
      index={0}
      hasMore={false}
      onNavigate={() => {}}
      onClose={onClose}
      onRetry={onRetry}
    />
  );
}
