"use client";

import { useCallback } from "react";
import { getGuestId } from "@/lib/guest/identity";
import { usePolledFeed } from "@/lib/hooks/use-polled-feed";
import type { WishesPage } from "@/lib/validation/wishes";
import { deleteWish, fetchWishesPage, updateWish } from "./api-client";

/** Wpisy księgi gości + edycja i usuwanie własnych. */
export function useWishes(token: string, initialPage: WishesPage | null) {
  const fetchPage = useCallback(
    (params: { cursor?: string; since?: number }) =>
      fetchWishesPage(token, { guestId: getGuestId(), ...params }),
    [token],
  );
  const feed = usePolledFeed(fetchPage, initialPage);
  const { updateItems } = feed;

  const editWish = useCallback(
    async (wishId: string, body: string) => {
      await updateWish(token, wishId, getGuestId(), body);
      updateItems((items) =>
        items.map((item) =>
          item.id === wishId ? { ...item, body, edited: true } : item,
        ),
      );
    },
    [token, updateItems],
  );

  const removeWish = useCallback(
    async (wishId: string) => {
      await deleteWish(token, wishId, getGuestId());
      updateItems((items) => items.filter((item) => item.id !== wishId));
    },
    [token, updateItems],
  );

  return { ...feed, editWish, removeWish };
}
