"use client";

import { useCallback } from "react";
import { usePolledFeed } from "@/lib/hooks/use-polled-feed";
import { getGuestId } from "@/lib/guest/identity";
import type { GalleryFilter, GalleryPage } from "@/lib/validation/gallery";
import { deleteGalleryItem, fetchGalleryPage } from "./api-client";

/** Dane galerii dla wybranego filtra + usuwanie własnych plików. */
export function useGallery(
  token: string,
  filter: GalleryFilter,
  initialPage: GalleryPage | null,
) {
  const fetchPage = useCallback(
    (params: { cursor?: string; since?: number }) =>
      fetchGalleryPage(token, { filter, guestId: getGuestId(), ...params }),
    [token, filter],
  );
  const feed = usePolledFeed(fetchPage, initialPage);
  const { updateItems } = feed;

  const removeItem = useCallback(
    async (mediaId: string) => {
      await deleteGalleryItem(token, mediaId, getGuestId());
      updateItems((items) => items.filter((item) => item.id !== mediaId));
    },
    [token, updateItems],
  );

  return { ...feed, removeItem };
}
