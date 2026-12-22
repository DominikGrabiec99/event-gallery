"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import type { FeedItemBase, FeedPage } from "@/lib/validation/feed";

const POLL_INTERVAL_MS = 15_000;

type FailedOperation = "first" | "more";

type FeedState<T> = {
  items: T[];
  nextCursor: string | null;
  status: "loading" | "ready" | "error";
  loadingMore: boolean;
  error: string | null;
  /** Która operacja się nie udała — „Spróbuj ponownie” powtarza właśnie ją. */
  failed: FailedOperation | null;
};

export type FeedFetcher<T extends FeedItemBase> = (params: {
  cursor?: string;
  since?: number;
}) => Promise<FeedPage<T>>;

/** Dokleja elementy bez duplikatów (ten sam element może przyjść z odświeżania i ze strony). */
function mergeItems<T extends FeedItemBase>(
  current: T[],
  incoming: T[],
  position: "start" | "end",
) {
  const known = new Set(current.map((item) => item.id));
  const fresh = incoming.filter((item) => !known.has(item.id));
  return position === "start" ? [...fresh, ...current] : [...current, ...fresh];
}

const LOAD_FAILED_MESSAGE = "Nie udało się wczytać danych.";

/**
 * Lista „od najnowszych” (galeria, księga gości): pierwsza strona (opcjonalnie
 * z serwera, potem odświeżona), doczytywanie kolejnych stron kursorem
 * i odświeżanie co 15 s, gdy karta jest widoczna. `fetchPage` musi być stabilne.
 */
export function usePolledFeed<T extends FeedItemBase>(
  fetchPage: FeedFetcher<T>,
  initialPage: FeedPage<T> | null,
) {
  const [state, setState] = useState<FeedState<T>>(() => ({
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
        const page = await fetchPage({});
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
          error: errorMessage(error, LOAD_FAILED_MESSAGE),
          failed: "first",
        }));
      }
    },
    [fetchPage],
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
      const page = await fetchPage({ cursor: nextCursor });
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
        error: errorMessage(error, LOAD_FAILED_MESSAGE),
        failed: "more",
      }));
    }
  }, [fetchPage]);

  const refresh = useCallback(async () => {
    const { items, status } = stateRef.current;
    if (status !== "ready") return;
    // Pusta lista albo bardzo dużo nowych elementów: wczytaj pierwszą stronę od nowa (po cichu).
    if (items.length === 0) return loadFirstPage({ silent: true });
    try {
      const page = await fetchPage({ since: items[0].publishedAt });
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
  }, [fetchPage, loadFirstPage]);

  const retry = useCallback(
    () => (stateRef.current.failed === "more" ? loadMore() : loadFirstPage()),
    [loadMore, loadFirstPage],
  );

  /** Lokalna zmiana listy po akcji użytkownika (usunięcie, edycja). */
  const updateItems = useCallback((update: (items: T[]) => T[]) => {
    setState((previous) => ({ ...previous, items: update(previous.items) }));
  }, []);

  // Po wejściu pobieramy pierwszą stronę z danymi gościa (np. które elementy są „moje”).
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

  return { ...state, loadMore, refresh, retry, updateItems };
}
