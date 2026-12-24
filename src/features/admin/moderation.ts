import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  bumpRevision,
  chunkIds,
  deleteContent,
  runBatch,
} from "@/lib/db/queries/content";
import { media, wishes, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  MODERATION_STATUSES,
  type ModerateMediaInput,
  type ModerateWishInput,
  type ModerationAction,
  type ModerationStatus,
} from "@/lib/validation/moderation";

/** Wynik Server Action; `T` to dane zwracane po sukcesie. */
export type ActionResult<T = object> =
  ({ ok: true } & T) | { ok: false; message: string };

const OK: ActionResult = { ok: true };
const DELETE_FAILED: ActionResult = {
  ok: false,
  message: "Nie udało się usunąć plików. Spróbuj ponownie.",
};

/** Z jakich statusów wolno wykonać akcję (szkice i niewysłane pliki nigdy). */
const SOURCES: Record<ModerationAction, ModerationStatus[]> = {
  approve: ["pending"],
  hide: ["pending", "visible"],
  show: ["hidden"],
  delete: [...MODERATION_STATUSES],
};

type StatusAction = Exclude<ModerationAction, "delete">;

/**
 * Nowe wartości pliku albo wpisu. Akceptacja to moment publikacji, a przywrócenie
 * zostawia dawną pozycję na liście.
 */
function statusChange(
  table: typeof media | typeof wishes,
  action: StatusAction,
  now: number,
) {
  if (action === "hide") return { status: "hidden" as const };
  return {
    status: "visible" as const,
    publishedAt:
      action === "approve"
        ? now
        : sql<number>`coalesce(${table.publishedAt}, ${now})`,
  };
}

export async function moderateMedia(
  db: Db,
  storage: StorageAdapter,
  { eventId, mediaIds, action }: ModerateMediaInput,
  now = Date.now(),
): Promise<ActionResult> {
  const matching = (ids: string[]): SQL =>
    and(
      eq(media.eventId, eventId),
      // Załączniki księgi moderuje się razem z wpisem.
      isNull(media.wishId),
      inArray(media.status, SOURCES[action]),
      inArray(media.id, ids),
    )!;

  if (action === "delete") {
    const records: MediaRecord[] = [];
    for (const ids of chunkIds(mediaIds)) {
      records.push(...(await db.select().from(media).where(matching(ids))));
    }
    const deleted = await deleteContent(db, storage, {
      eventId,
      media: records,
    });
    return deleted ? OK : DELETE_FAILED;
  }

  await runBatch(db, [
    ...chunkIds(mediaIds).map((ids) =>
      db
        .update(media)
        .set(statusChange(media, action, now))
        .where(matching(ids)),
    ),
    // Akceptacja tylko dodaje pliki, więc goście nie muszą przeładowywać list.
    ...(action === "approve" ? [] : [bumpRevision(db, eventId)]),
  ]);
  return OK;
}

/** Wpis razem z załącznikiem. */
export async function moderateWish(
  db: Db,
  storage: StorageAdapter,
  { eventId, wishId, action }: ModerateWishInput,
  now = Date.now(),
): Promise<ActionResult> {
  const matching = and(
    eq(wishes.id, wishId),
    eq(wishes.eventId, eventId),
    inArray(wishes.status, SOURCES[action]),
  )!;
  const attached = and(eq(media.wishId, wishId), eq(media.eventId, eventId))!;

  if (action === "delete") {
    const [wish] = await db.select().from(wishes).where(matching);
    if (!wish) return OK;
    const deleted = await deleteContent(db, storage, {
      eventId,
      media: await db.select().from(media).where(attached),
      wishIds: [wishId],
    });
    return deleted ? OK : DELETE_FAILED;
  }

  const wishMatches = sql`exists (select 1 from ${wishes} where ${matching})`;
  // Wpis zmieniamy na końcu: wcześniejsze kroki sprawdzają jego status.
  await runBatch(db, [
    ...(action === "approve" ? [] : [bumpRevision(db, eventId, wishMatches)]),
    db
      .update(media)
      .set(statusChange(media, action, now))
      .where(
        and(attached, inArray(media.status, SOURCES[action]), wishMatches),
      ),
    db
      .update(wishes)
      .set(statusChange(wishes, action, now))
      .where(matching),
  ]);
  return OK;
}
