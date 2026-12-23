import { and, count, eq, isNull, not, type SQL } from "drizzle-orm";
import { toGalleryItem } from "@/features/gallery/server";
import { attachmentsFor, toWishItem } from "@/features/wishes/server";
import type { Db } from "@/lib/db/client";
import {
  FEED_FETCH_LIMIT,
  feedConditions,
  feedOrder,
  toFeedPage,
} from "@/lib/db/queries/feed";
import { media, wishes, type EventRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  FEED_PAGE_SIZE,
  type FeedCursor,
  type FeedPage,
} from "@/lib/validation/feed";
import type { GalleryItem } from "@/lib/validation/gallery";
import {
  MODERATION_STATUSES,
  type ModerationStatus,
} from "@/lib/validation/moderation";
import type { WishItem } from "@/lib/validation/wishes";

export type ModerationPage<T extends GalleryItem | WishItem> = FeedPage<T> & {
  /** Kiedy wydano linki do plików. */
  issuedAt: number;
};

type Query = { status: ModerationStatus; cursor?: FeedCursor };

/** Organizator zawsze widzi autora. */
const ADMIN_VIEW = { showAuthor: true };

/**
 * Lista moderacji to zawsze „od najnowszych do strony za kursorem”, więc
 * odświeżenie i zaznaczanie obejmują wszystko, co widać. Zwraca, ile elementów
 * jest przed kursorem.
 */
async function countBeforeCursor(
  db: Db,
  table: typeof media | typeof wishes,
  where: SQL,
  cursor: FeedCursor | undefined,
): Promise<number> {
  if (!cursor) return 0;
  const [older] = feedConditions(table, { cursor });
  const [row] = await db
    .select({ count: count() })
    .from(table)
    .where(and(where, not(older)));
  return row.count;
}

export async function listModerationMedia(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  { status, cursor }: Query,
): Promise<ModerationPage<GalleryItem>> {
  const where = and(
    eq(media.eventId, event.id),
    isNull(media.wishId),
    eq(media.status, status),
  )!;
  const shown = await countBeforeCursor(db, media, where, cursor);
  const records = await db
    .select()
    .from(media)
    .where(where)
    .orderBy(...feedOrder(media))
    .limit(shown + FEED_FETCH_LIMIT);
  const page = await toFeedPage(
    records,
    (record) => toGalleryItem(record, ADMIN_VIEW, storage, undefined),
    event.contentRevision,
    shown + FEED_PAGE_SIZE,
  );
  return { ...page, issuedAt: Date.now() };
}

export async function listModerationWishes(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  { status, cursor }: Query,
): Promise<ModerationPage<WishItem>> {
  const where = and(eq(wishes.eventId, event.id), eq(wishes.status, status))!;
  const shown = await countBeforeCursor(db, wishes, where, cursor);
  const records = await db
    .select()
    .from(wishes)
    .where(where)
    .orderBy(...feedOrder(wishes))
    .limit(shown + FEED_FETCH_LIMIT);
  const attachments = await attachmentsFor(
    db,
    records.map((record) => record.id),
    [...MODERATION_STATUSES],
  );
  const page = await toFeedPage(
    records,
    (wish) =>
      toWishItem(
        wish,
        attachments.get(wish.id),
        ADMIN_VIEW,
        storage,
        undefined,
      ),
    event.contentRevision,
    shown + FEED_PAGE_SIZE,
  );
  return { ...page, issuedAt: Date.now() };
}
