import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
import type { Db } from "@/lib/db/client";
import { media, wishes } from "@/lib/db/schema";
import { MODERATION_STATUSES } from "@/lib/validation/moderation";

/** Przybliżony rozmiar miniatury (nie zapisujemy go w bazie). */
export const THUMB_BYTES_ESTIMATE = 60_000;
const RECENT_LIMIT = 6;

/** Pliki, które dotarły (także załączniki księgi). */
const uploaded = (eventId: string) =>
  and(
    eq(media.eventId, eventId),
    inArray(media.status, [...MODERATION_STATUSES]),
  );

export async function getEventUsage(
  db: Db,
  eventId: string,
): Promise<{ guests: number; bytes: number }> {
  const guests = await union(
    db.select({ guestId: media.guestId }).from(media).where(uploaded(eventId)),
    db
      .select({ guestId: wishes.guestId })
      .from(wishes)
      .where(and(eq(wishes.eventId, eventId), ne(wishes.status, "draft"))),
  );
  const [{ bytes }] = await db
    .select({
      bytes: sql<number>`coalesce(sum(${media.sizeBytes}), 0) + count(${media.thumbKey}) * ${THUMB_BYTES_ESTIMATE}`,
    })
    .from(media)
    .where(uploaded(eventId));
  return { guests: guests.length, bytes };
}

/** Ostatnio dodane pliki galerii. */
export function listRecentMedia(db: Db, eventId: string) {
  return db
    .select()
    .from(media)
    .where(and(uploaded(eventId), isNull(media.wishId)))
    .orderBy(desc(media.createdAt), desc(media.id))
    .limit(RECENT_LIMIT);
}
