"use client";

import { useState } from "react";
import { useViewerFallback } from "@/features/gallery/use-viewer-fallback";
import type { WishItem } from "@/lib/validation/wishes";

/**
 * Załącznik otwarty w podglądzie. Trzymamy id wpisu, a nie obiekt: gdy wpis
 * zniknie, podgląd się zamyka (`notice` mówi dlaczego).
 */
export function useViewedAttachment(wishes: readonly WishItem[]) {
  const [viewedId, setViewedId] = useState<string | null>(null);
  const attached = wishes.filter((wish) => wish.attachment);
  const close = () => setViewedId(null);
  const { notice } = useViewerFallback(attached, viewedId, close);
  return {
    viewed: attached.find((wish) => wish.id === viewedId)?.attachment ?? null,
    open: setViewedId,
    close,
    notice,
  };
}
