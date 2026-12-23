"use client";

import { useState } from "react";
import type { FeedItemBase, FeedPage } from "@/lib/validation/feed";
import { createFeedData, replaceFeed, type KeepUrls } from "./feed-state";

/**
 * Lista odświeżana przez serwer (router.refresh): każdy odczyt przynosi nowe
 * linki, a elementom zostawiamy dotychczasowe, dopóki są młode.
 */
export function useStableUrls<T extends FeedItemBase>(
  page: FeedPage<T> & { issuedAt: number },
  keepUrls: KeepUrls<T>,
): T[] {
  const [held, setHeld] = useState(() => ({
    page,
    data: createFeedData(page, page.issuedAt),
  }));
  if (held.page !== page) {
    setHeld({
      page,
      data: replaceFeed(held.data, page, keepUrls, page.issuedAt),
    });
  }
  return held.data.items;
}
