import { and, asc, desc, eq, gt, gte, lt, or, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import {
  encodeCursor,
  FEED_PAGE_SIZE,
  type FeedCursor,
  type FeedItemBase,
  type FeedPage,
} from "@/lib/validation/feed";

type FeedColumns = { publishedAt: SQLiteColumn; id: SQLiteColumn };

/**
 * Warunki `since` / kursora dla list sortowanych po (publishedAt, id), domyślnie
 * malejąco; `ascending` = od najstarszych.
 */
export function feedConditions(
  columns: FeedColumns,
  query: { cursor?: FeedCursor; since?: number },
  { ascending = false } = {},
): SQL[] {
  const conditions: SQL[] = [];
  if (query.since !== undefined) {
    // >=, bo dwa elementy mogą mieć tę samą milisekundę (klient usuwa duplikaty).
    conditions.push(gte(columns.publishedAt, query.since));
  }
  if (query.cursor) {
    const { publishedAt, id } = query.cursor;
    const past = ascending ? gt : lt;
    conditions.push(
      or(
        past(columns.publishedAt, publishedAt),
        and(eq(columns.publishedAt, publishedAt), past(columns.id, id)),
      )!,
    );
  }
  return conditions;
}

export function feedOrder(columns: FeedColumns, { ascending = false } = {}) {
  const order = ascending ? asc : desc;
  return [order(columns.publishedAt), order(columns.id)] as const;
}

/** Pobierz FEED_PAGE_SIZE + 1 rekordów; ten nadmiarowy mówi, czy jest następna strona. */
export const FEED_FETCH_LIMIT = FEED_PAGE_SIZE + 1;

/**
 * `revision` to `events.content_revision` odczytane przed listą: zmiana w trakcie
 * odczytu da klientowi starszy numer, więc przeładuje listę jeszcze raz.
 */
export async function toFeedPage<R, T extends FeedItemBase>(
  records: R[],
  toItem: (record: R) => Promise<T> | T,
  revision: number,
  pageSize = FEED_PAGE_SIZE,
): Promise<FeedPage<T>> {
  // Przed podpisaniem: wiek linków liczymy z zapasem.
  const issuedAt = Date.now();
  const items = await Promise.all(records.slice(0, pageSize).map(toItem));
  const last = items.at(-1);
  return {
    items,
    nextCursor: records.length > pageSize && last ? encodeCursor(last) : null,
    revision,
    issuedAt,
  };
}
