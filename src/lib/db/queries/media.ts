import { and, eq, inArray } from "drizzle-orm";
import { apiError } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { media, type MediaRecord } from "@/lib/db/schema";
import { mediaObjectKeys } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";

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

/**
 * Usuwa pliki: najpierw obiekty w storage, potem rekordy (gdy storage zawiedzie,
 * rekordy zostają i można spróbować ponownie). Zwraca null albo odpowiedź błędu.
 */
export async function deleteMediaRecords(
  db: Db,
  storage: StorageAdapter,
  records: MediaRecord[],
  failureMessage: string,
): Promise<Response | null> {
  if (records.length === 0) return null;
  try {
    await storage.delete(records.flatMap(mediaObjectKeys));
    await db.delete(media).where(
      inArray(
        media.id,
        records.map((record) => record.id),
      ),
    );
  } catch (error) {
    console.error("deleteMediaRecords failed", error);
    return apiError(500, "DELETE_FAILED", failureMessage);
  }
  return null;
}
