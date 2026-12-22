"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getGuestId } from "@/lib/guest/identity";
import type {
  GalleryFilter,
  GalleryItem,
  GalleryPage,
} from "@/lib/validation/gallery";
import { deleteGalleryItem, fetchGalleryPage } from "./api-client";

const POLL_INTERVAL_MS = 15_000;

type FailedOperation = "first" | "more";

type GalleryState = {
  items: GalleryItem[];
  nextCursor: string | null;
  status: "loading" | "ready" | "error";
  loadingMore: boolean;
  error: string | null;
  /** Która operacja się nie udała — „Spróbuj ponownie” powtarza właśnie ją. */
  failed: FailedOperation | null;
};

/** Dokleja elementy bez duplikatów (ten sam plik może przyjść z odświeżania i ze strony). */
function mergeItems(
  current: GalleryItem[],
  incoming: GalleryItem[],
  position: "start" | "end",
) {
  const known = new Set(current.map((item) => item.id));
  const fresh = incoming.filter((item) => !known.has(item.id));
  return position === "start" ? [...fresh, ...current] : [...current, ...fresh];
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Nie udało się wczytać galerii.";

/**
 * Dane galerii: pierwsza strona (z serwera, potem odświeżona z guestId),
 * doczytywanie kolejnych stron, odświeżanie co 15 s, gdy karta jest widoczna.
 */
export function useGallery(
  token: string,
  filter: GalleryFilter,
  initialPage: GalleryPage | null,
) {
  const [state, setState] = useState<GalleryState>(() => ({
    items: initialPage?.items ?? [],
    nextCursor: initialPage?.nextCursor ?? null,
    status: initialPage ? "ready" : "loading",
    loadingMore: false,
    error: null,
    failed: null,
  }));
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  /** `silent`: przeładowanie w tle — bez skeletonu i bez zmiany stanu przy błędzie. */
  const loadFirstPage = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setState((previous) => ({
          ...previous,
          status: previous.items.length ? previous.status : "loading",
          error: null,
          failed: null,
        }));
      }
      try {
        const page = await fetchGalleryPage(token, {
          filter,
          guestId: getGuestId(),
        });
        setState({
          ...page,
          status: "ready",
          loadingMore: false,
          error: null,
          failed: null,
        });
      } catch (error) {
        if (silent) return;
        setState((previous) => ({
          ...previous,
          status: previous.items.length ? "ready" : "error",
          error: errorMessage(error),
          failed: "first",
        }));
      }
    },
    [token, filter],
  );

  const loadMore = useCallback(async () => {
    const { nextCursor, loadingMore } = stateRef.current;
    if (!nextCursor || loadingMore) return;
    setState((previous) => ({
      ...previous,
      loadingMore: true,
      error: null,
      failed: null,
    }));
    try {
      const page = await fetchGalleryPage(token, {
        filter,
        guestId: getGuestId(),
        cursor: nextCursor,
      });
      setState((previous) => ({
        ...previous,
        items: mergeItems(previous.items, page.items, "end"),
        nextCursor: page.nextCursor,
        loadingMore: false,
      }));
    } catch (error) {
      setState((previous) => ({
        ...previous,
        loadingMore: false,
        error: errorMessage(error),
        failed: "more",
      }));
    }
  }, [token, filter]);

  const refresh = useCallback(async () => {
    const { items, status } = stateRef.current;
    if (status !== "ready") return;
    // Pusta galeria albo bardzo dużo nowych plików: najprościej wczytać pierwszą stronę od nowa.
    if (items.length === 0) return loadFirstPage({ silent: true });
    try {
      const page = await fetchGalleryPage(token, {
        filter,
        guestId: getGuestId(),
        since: items[0].publishedAt,
      });
      if (page.nextCursor) return loadFirstPage({ silent: true });
      if (page.items.length) {
        setState((previous) => ({
          ...previous,
          items: mergeItems(previous.items, page.items, "start"),
        }));
      }
    } catch {
      // Ciche odświeżanie w tle — spróbujemy przy następnym cyklu.
    }
  }, [token, filter, loadFirstPage]);

  const retry = useCallback(
    () => (stateRef.current.failed === "more" ? loadMore() : loadFirstPage()),
    [loadMore, loadFirstPage],
  );

  const removeItem = useCallback(
    async (mediaId: string) => {
      await deleteGalleryItem(token, mediaId, getGuestId());
      setState((previous) => ({
        ...previous,
        items: previous.items.filter((item) => item.id !== mediaId),
      }));
    },
    [token],
  );

  // Po wejściu (i przy zmianie filtra) pobieramy stronę z guestId, żeby wiedzieć, które pliki są „moje”.
  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = setInterval(tick, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  return { ...state, loadMore, refresh, retry, removeItem };
}
