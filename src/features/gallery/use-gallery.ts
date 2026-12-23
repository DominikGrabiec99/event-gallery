"use client";

import { useCallback } from "react";
import { ApiClientError } from "@/lib/api/client";
import { keepMediaUrls } from "@/lib/hooks/feed-state";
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
  const feed = usePolledFeed(fetchPage, initialPage, keepMediaUrls);
  const { updateItems } = feed;

  const removeItem = useCallback(
    async (mediaId: string) => {
      try {
        await deleteGalleryItem(token, mediaId, getGuestId());
      } catch (error) {
        // Ktoś usunął plik wcześniej — cel i tak jest osiągnięty.
        const alreadyGone =
          error instanceof ApiClientError && error.code === "MEDIA_NOT_FOUND";
        if (!alreadyGone) throw error;
      }
      updateItems((items) => items.filter((item) => item.id !== mediaId));
    },
    [token, updateItems],
  );

  return { ...feed, removeItem };
}
