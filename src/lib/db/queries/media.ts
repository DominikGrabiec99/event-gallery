import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { media, type MediaRecord } from "@/lib/db/schema";

/** Plik wydarzenia należący do danego gościa (null, gdy nie istnieje albo jest cudzy). */
export async function findGuestMedia(
  db: Db,
  ids: { eventId: string; mediaId: string; guestId: string },
): Promise<MediaRecord | null> {
  const [record] = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.id, ids.mediaId),
        eq(media.eventId, ids.eventId),
        eq(media.guestId, ids.guestId),
      ),
    );
  return record ?? null;
}
