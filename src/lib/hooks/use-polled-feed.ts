"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, errorMessage } from "@/lib/api/client";
import type { FeedItemBase, FeedPage } from "@/lib/validation/feed";
import {
  createFeedData,
  mergeFeed,
  replaceFeed,
  syncFeed,
  type FeedData,
  type FeedFetcher,
  type KeepUrls,
} from "./feed-state";
import { useVisibleInterval } from "./use-visible-interval";

type FailedOperation = "first" | "more";

type FeedState<T> = FeedData<T> & {
  status: "loading" | "ready" | "error";
  loadingMore: boolean;
  error: string | null;
  /** Która operacja się nie udała — „Spróbuj ponownie” powtarza właśnie ją. */
  failed: FailedOperation | null;
};

const LOAD_FAILED_MESSAGE = "Nie udało się wczytać danych.";

/**
 * Lista „od najnowszych” (galeria, księga gości): pierwsza strona (opcjonalnie
 * z serwera, potem odświeżona), doczytywanie kolejnych stron kursorem
 * i odświeżanie co 15 s, gdy karta jest widoczna. Odczyty idą po kolei.
 * `fetchPage` i `keepUrls` muszą być stabilne.
 */
export function usePolledFeed<T extends FeedItemBase>(
  fetchPage: FeedFetcher<T>,
  initialPage: FeedPage<T> | null,
  keepUrls: KeepUrls<T>,
) {
  const router = useRouter();
  const [state, setState] = useState<FeedState<T>>(() => ({
    ...createFeedData(initialPage, Date.now()),
    status: initialPage ? "ready" : "loading",
    loadingMore: false,
    error: null,
    failed: null,
  }));
  const stateRef = useRef(state);
  const commit = useCallback(
    (update: (current: FeedState<T>) => FeedState<T>) => {
      stateRef.current = update(stateRef.current);
      setState(stateRef.current);
    },
    [],
  );
  /** Zmienia tylko dane listy, bez stanów ładowania i błędów. */
  const commitData = useCallback(
    (update: (data: FeedData<T>) => FeedData<T>) =>
      commit((current) => ({ ...current, ...update(current) })),
    [commit],
  );

  const queue = useRef(Promise.resolve());
  const waiting = useRef(new Set<string>());
  /**
   * Kolejkuje odczyt; ten sam rodzaj nie czeka w kolejce dwa razy. „Starsze”
   * blokują też w trakcie, żeby nie doczytać od razu kolejnej strony; inne
   * zamówione w trakcie wykonają się jeszcze raz (np. po wysłaniu pliku).
   */
  const enqueue = useCallback(
    (kind: "first" | "more" | "refresh", operation: () => Promise<void>) => {
      if (waiting.current.has(kind)) return queue.current;
      waiting.current.add(kind);
      queue.current = queue.current
        .then(() => {
          if (kind !== "more") waiting.current.delete(kind);
          return operation();
        })
        .catch((error) => console.error(error))
        .finally(() => {
          if (kind === "more") waiting.current.delete(kind);
        });
      return queue.current;
    },
    [],
  );

  /** Wyłączona księga albo stary link: serwer wyrenderuje właściwy widok. */
  const checkGone = useCallback(
    (error: unknown) => {
      if (
        error instanceof ApiClientError &&
        (error.status === 403 || error.status === 404)
      ) {
        router.refresh();
      }
    },
    [router],
  );

  const loadFirstPage = useCallback(
    () =>
      enqueue("first", async () => {
        commit((current) => ({
          ...current,
          status: current.items.length ? current.status : "loading",
          error: null,
          failed: null,
        }));
        try {
          const page = await fetchPage({});
          commit((current) => ({
            ...current,
            ...replaceFeed(current, page, keepUrls, Date.now()),
            status: "ready",
          }));
        } catch (error) {
          checkGone(error);
          commit((current) => ({
            ...current,
            status: current.items.length ? "ready" : "error",
            error: errorMessage(error, LOAD_FAILED_MESSAGE),
            failed: "first",
          }));
        }
      }),
    [enqueue, commit, fetchPage, keepUrls, checkGone],
  );

  const loadMore = useCallback(
    () =>
      enqueue("more", async () => {
        const { nextCursor } = stateRef.current;
        if (!nextCursor) return;
        commit((current) => ({
          ...current,
          loadingMore: true,
          error: null,
          failed: null,
        }));
        try {
          const page = await fetchPage({ cursor: nextCursor });
          commit((current) => ({
            ...current,
            ...mergeFeed(current, page.items, keepUrls, Date.now()),
            nextCursor: page.nextCursor,
            loadingMore: false,
          }));
        } catch (error) {
          checkGone(error);
          commit((current) => ({
            ...current,
            loadingMore: false,
            error: errorMessage(error, LOAD_FAILED_MESSAGE),
            failed: "more",
          }));
        }
      }),
    [enqueue, commit, fetchPage, keepUrls, checkGone],
  );

  const refresh = useCallback(
    () =>
      enqueue("refresh", async () => {
        if (stateRef.current.status !== "ready") return;
        try {
          const update = await syncFeed(
            stateRef.current,
            fetchPage,
            keepUrls,
            Date.now(),
          );
          commit((current) => ({
            ...current,
            ...update(current),
            error: null,
            failed: null,
          }));
        } catch (error) {
          // Ciche odświeżanie w tle — spróbujemy przy następnym cyklu.
          checkGone(error);
        }
      }),
    [enqueue, commit, fetchPage, keepUrls, checkGone],
  );

  const retry = useCallback(
    () => (stateRef.current.failed === "more" ? loadMore() : loadFirstPage()),
    [loadMore, loadFirstPage],
  );

  /**
   * Lokalna zmiana listy po akcji użytkownika (usunięcie, edycja). Nakładana od
   * razu i jeszcze raz po trwającym odczycie, który mógł przynieść stare dane.
   */
  const updateItems = useCallback(
    (update: (items: T[]) => T[]) => {
      const apply = () =>
        commitData((data) => ({ ...data, items: update(data.items) }));
      apply();
      queue.current = queue.current.then(apply);
    },
    [commitData],
  );

  // Po wejściu pobieramy pierwszą stronę z danymi gościa (np. które elementy są „moje”).
  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  useVisibleInterval(() => void refresh());

  return { ...state, loadMore, refresh, retry, updateItems };
}
