import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  or,
  type SQL,
} from "drizzle-orm";
import { apiError, mediaNotFound } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { findGuestMedia } from "@/lib/db/queries/media";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  encodeCursor,
  GALLERY_PAGE_SIZE,
  type GalleryItem,
  type GalleryPage,
  type GalleryQuery,
} from "@/lib/validation/gallery";

function filterConditions(event: EventRecord, query: GalleryQuery): SQL[] {
  const conditions: SQL[] = [
    eq(media.eventId, event.id),
    isNotNull(media.publishedAt),
  ];
  if (query.filter === "mine" && query.guestId) {
    // Własne pliki gość widzi także przed akceptacją organizatora.
    conditions.push(
      eq(media.guestId, query.guestId),
      inArray(media.status, ["visible", "pending"]),
    );
  } else {
    conditions.push(eq(media.status, "visible"));
  }
  if (query.filter === "video") conditions.push(eq(media.kind, "video"));
  return conditions;
}

async function toGalleryItem(
  record: MediaRecord,
  event: EventRecord,
  storage: StorageAdapter,
  guestId: string | undefined,
): Promise<GalleryItem> {
  return {
    id: record.id,
    kind: record.kind,
    status: record.status,
    thumbUrl: record.thumbKey
      ? await storage.createDownloadUrl(record.thumbKey)
      : null,
    url: await storage.createDownloadUrl(record.originalKey),
    width: record.width,
    height: record.height,
    durationS: record.durationS,
    authorName: event.showAuthor ? record.guestName : null,
    publishedAt: record.publishedAt ?? record.createdAt,
    mine: guestId !== undefined && record.guestId === guestId,
  };
}

/**
 * Strona galerii od najnowszych (stronicowanie kursorem) albo — z `since` —
 * pliki dodane po ostatnim odświeżeniu.
 */
export async function listGallery(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  query: GalleryQuery,
): Promise<GalleryPage> {
  const conditions = filterConditions(event, query);
  if (query.since !== undefined) {
    // >=, bo dwa pliki mogą trafić do galerii w tej samej milisekundzie (klient usuwa duplikaty).
    conditions.push(gte(media.publishedAt, query.since));
  }
  if (query.cursor) {
    const { publishedAt, id } = query.cursor;
    conditions.push(
      or(
        lt(media.publishedAt, publishedAt),
        and(eq(media.publishedAt, publishedAt), lt(media.id, id)),
      )!,
    );
  }

  const records = await db
    .select()
    .from(media)
    .where(and(...conditions))
    .orderBy(desc(media.publishedAt), desc(media.id))
    .limit(GALLERY_PAGE_SIZE + 1);

  const page = records.slice(0, GALLERY_PAGE_SIZE);
  const items = await Promise.all(
    page.map((record) => toGalleryItem(record, event, storage, query.guestId)),
  );
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      records.length > GALLERY_PAGE_SIZE && last ? encodeCursor(last) : null,
  };
}

/** Usuwa własny plik gościa: rekord i obiekty w storage. */
export async function deleteOwnMedia(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  mediaId: string,
  guestId: string,
): Promise<Response> {
  const record = await findGuestMedia(db, {
    eventId: event.id,
    mediaId,
    guestId,
  });
  if (!record) return mediaNotFound();
  try {
    await storage.delete([
      record.originalKey,
      ...(record.thumbKey ? [record.thumbKey] : []),
    ]);
  } catch (error) {
    console.error("deleteOwnMedia storage failed", error);
    return apiError(
      500,
      "DELETE_FAILED",
      "Nie udało się usunąć pliku. Spróbuj ponownie.",
    );
  }
  await db.delete(media).where(eq(media.id, mediaId));
  return new Response(null, { status: 204 });
}
