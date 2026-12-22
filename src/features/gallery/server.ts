import { and, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { mediaNotFound } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { deleteMediaRecords, findGuestMedia } from "@/lib/db/queries/media";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  FEED_FETCH_LIMIT,
  feedConditions,
  feedOrder,
  toFeedPage,
} from "@/lib/db/queries/feed";
import type {
  GalleryItem,
  GalleryPage,
  GalleryQuery,
} from "@/lib/validation/gallery";

function filterConditions(event: EventRecord, query: GalleryQuery): SQL[] {
  const conditions: SQL[] = [
    eq(media.eventId, event.id),
    isNotNull(media.publishedAt),
    // Załączniki księgi gości są widoczne tylko przy wpisach.
    isNull(media.wishId),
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

export async function toGalleryItem(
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
  const records = await db
    .select()
    .from(media)
    .where(
      and(...filterConditions(event, query), ...feedConditions(media, query)),
    )
    .orderBy(...feedOrder(media))
    .limit(FEED_FETCH_LIMIT);
  return toFeedPage(records, (record) =>
    toGalleryItem(record, event, storage, query.guestId),
  );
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
  // Załącznik wpisu usuwa się razem z wpisem w księdze gości.
  if (!record || record.wishId) return mediaNotFound();
  const failed = await deleteMediaRecords(
    db,
    storage,
    [record],
    "Nie udało się usunąć pliku. Spróbuj ponownie.",
  );
  return failed ?? new Response(null, { status: 204 });
}
