import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { chunk } from "@/lib/async/collections";
import type { Db } from "@/lib/db/client";
import { events, media, wishes, type MediaRecord } from "@/lib/db/schema";
import { mediaObjectKeys } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";

/** D1 przyjmuje maks. 100 parametrów w zapytaniu (poza id są jeszcze warunki). */
const IDS_PER_QUERY = 80;

/** Dzieli listę id na porcje mieszczące się w jednym zapytaniu `IN (...)`. */
export function chunkIds<T>(ids: readonly T[]): T[][] {
  return chunk(ids, IDS_PER_QUERY);
}

type BatchStatements = Parameters<Db["batch"]>[0];

/** Zapytania w jednej transakcji D1, w podanej kolejności. */
export function runBatch(db: Db, statements: BatchStatements[number][]) {
  return db.batch(statements as unknown as BatchStatements);
}

/**
 * Podbija `content_revision` (do wykonania w jednym batchu ze zmianą danych),
 * więc goście przeładują listy. `when` ogranicza to do faktycznej zmiany.
 */
export function bumpRevision(db: Db, eventId: string, when?: SQL) {
  return db
    .update(events)
    .set({ contentRevision: sql`${events.contentRevision} + 1` })
    .where(and(eq(events.id, eventId), when));
}

/**
 * Usuwa pliki i opcjonalnie wpisy: najpierw obiekty w storage, potem rekordy
 * (gdy storage zawiedzie, rekordy zostają i można spróbować ponownie).
 */
export async function deleteContent(
  db: Db,
  storage: StorageAdapter,
  {
    eventId,
    media: records,
    wishIds = [],
    bumpWhen,
  }: {
    eventId: string;
    media: MediaRecord[];
    wishIds?: string[];
    /** `false` = usuwane rzeczy nie były na listach; SQL = warunek podbicia. */
    bumpWhen?: SQL | false;
  },
): Promise<boolean> {
  if (records.length === 0 && wishIds.length === 0) return true;
  try {
    await storage.delete(records.flatMap(mediaObjectKeys));
    await runBatch(db, [
      // Najpierw, bo warunek może dotyczyć usuwanych rekordów.
      ...(bumpWhen === false ? [] : [bumpRevision(db, eventId, bumpWhen)]),
      ...chunkIds(records.map((record) => record.id)).map((ids) =>
        db
          .delete(media)
          .where(and(eq(media.eventId, eventId), inArray(media.id, ids))),
      ),
      ...chunkIds(wishIds).map((ids) =>
        db
          .delete(wishes)
          .where(and(eq(wishes.eventId, eventId), inArray(wishes.id, ids))),
      ),
    ]);
  } catch (error) {
    console.error("deleteContent failed", error);
    return false;
  }
  return true;
}
