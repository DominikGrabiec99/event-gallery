import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { cache } from "react";
import { getDb, type Db } from "@/lib/db/client";
import { media, wishes, type MediaRecord } from "@/lib/db/schema";
import {
  MODERATION_STATUSES,
  type ModerationStatus,
} from "@/lib/validation/moderation";

export type StatusCounts = Record<ModerationStatus, number>;

export type EventCounts = {
  /** Pliki galerii (bez załączników księgi). */
  media: Record<MediaRecord["kind"], StatusCounts>;
  /** Wszystkie pliki galerii według statusu. */
  files: StatusCounts;
  wishes: StatusCounts;
  /** Pliki i wpisy czekające na akceptację. */
  pending: number;
};

const empty = (): StatusCounts => ({ pending: 0, visible: 0, hidden: 0 });

export function totalCount(counts: StatusCounts): number {
  return MODERATION_STATUSES.reduce((sum, status) => sum + counts[status], 0);
}

export async function getEventCounts(
  db: Db,
  eventId: string,
): Promise<EventCounts> {
  const mediaRows = await db
    .select({ kind: media.kind, status: media.status, count: count() })
    .from(media)
    .where(
      and(
        eq(media.eventId, eventId),
        isNull(media.wishId),
        inArray(media.status, [...MODERATION_STATUSES]),
      ),
    )
    .groupBy(media.kind, media.status);
  const wishRows = await db
    .select({ status: wishes.status, count: count() })
    .from(wishes)
    .where(
      and(
        eq(wishes.eventId, eventId),
        inArray(wishes.status, [...MODERATION_STATUSES]),
      ),
    )
    .groupBy(wishes.status);

  const byKind = { photo: empty(), video: empty() };
  const files = empty();
  for (const row of mediaRows) {
    const status = row.status as ModerationStatus;
    byKind[row.kind][status] = row.count;
    files[status] += row.count;
  }
  const wishCounts = empty();
  for (const row of wishRows) {
    wishCounts[row.status as ModerationStatus] = row.count;
  }
  return {
    media: byKind,
    files,
    wishes: wishCounts,
    pending: files.pending + wishCounts.pending,
  };
}

/** Jedno liczenie na żądanie (nagłówek i treść strony). */
export const loadEventCounts = cache((eventId: string) =>
  getEventCounts(getDb(), eventId),
);
