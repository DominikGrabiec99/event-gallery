import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { cache } from "react";
import { countExportFiles } from "@/features/export/server";
import { getDb, type Db } from "@/lib/db/client";
import { media, wishes, type MediaRecord } from "@/lib/db/schema";
import {
  MODERATION_STATUSES,
  type ModerationStatus,
} from "@/lib/validation/moderation";
import type { OutsideExport } from "@/lib/validation/export";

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

export type DeletionCounts = {
  /** Pliki i wpisy, które obejmuje pełny eksport. */
  files: number;
  wishes: number;
  /** Zniknie bez kopii: niedokończone wysyłki i wpisy w każdym wieku. */
  outside: OutsideExport;
};

/** Wszystko, co zniknie razem z wydarzeniem, z podziałem na eksport i resztę. */
export async function getDeletionCounts(
  db: Db,
  eventId: string,
): Promise<DeletionCounts> {
  const [all] = await db
    .select({ count: count() })
    .from(media)
    .where(eq(media.eventId, eventId));
  const wishRows = await db
    .select({ status: wishes.status, count: count() })
    .from(wishes)
    .where(eq(wishes.eventId, eventId))
    .groupBy(wishes.status);
  const exported = await countExportFiles(db, eventId);
  let written = 0;
  let drafts = 0;
  for (const row of wishRows) {
    if (row.status === "draft") drafts += row.count;
    else written += row.count;
  }
  return {
    files: exported,
    wishes: written,
    outside: { files: all.count - exported, drafts },
  };
}

/** Jedno liczenie na żądanie (nagłówek i treść strony). */
export const loadEventCounts = cache((eventId: string) =>
  getEventCounts(getDb(), eventId),
);
