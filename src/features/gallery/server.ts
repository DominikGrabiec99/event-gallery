import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
} from "drizzle-orm";
import { deleteFailed, mediaNotFound } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { deleteContent } from "@/lib/db/queries/content";
import { findGuestMedia } from "@/lib/db/queries/media";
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

/** Pliki należące do galerii wydarzenia. */
export function galleryConditions(event: EventRecord): SQL[] {
  return [
    eq(media.eventId, event.id),
    isNotNull(media.publishedAt),
    // Załączniki księgi gości są widoczne tylko przy wpisach.
    isNull(media.wishId),
  ];
}

/** Własne pliki gość widzi także przed akceptacją organizatora. */
function ownMedia(guestId: string): SQL {
  return and(
    eq(media.guestId, guestId),
    inArray(media.status, ["visible", "pending"]),
  )!;
}

/** Zaakceptowane pliki oraz własne czekające na akceptację. */
export function visibleToGuest(guestId: string | undefined): SQL {
  const visible = eq(media.status, "visible");
  return guestId ? or(visible, ownMedia(guestId))! : visible;
}

function filterConditions(event: EventRecord, query: GalleryQuery): SQL[] {
  const conditions = galleryConditions(event);
  conditions.push(
    query.filter === "mine" && query.guestId
      ? ownMedia(query.guestId)
      : eq(media.status, "visible"),
  );
  if (query.filter === "video") conditions.push(eq(media.kind, "video"));
  return conditions;
}

export async function toGalleryItem(
  record: MediaRecord,
  event: Pick<EventRecord, "showAuthor">,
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
    sizeBytes: record.sizeBytes,
    authorName: event.showAuthor ? record.guestName : null,
    addedAt: record.createdAt,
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
  return toFeedPage(
    records,
    (record) => toGalleryItem(record, event, storage, query.guestId),
    event.contentRevision,
  );
}

const UNFINISHED: MediaRecord["status"][] = ["uploading", "failed"];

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
  const unfinished = UNFINISHED.includes(record.status);
  // Przyjęty załącznik wpisu usuwa się razem z wpisem w księdze gości.
  if (record.wishId && !unfinished) return mediaNotFound();
  const deleted = await deleteContent(db, storage, {
    eventId: event.id,
    media: [record],
    // Niedokończonej wysyłki nie było na żadnej liście. Stan sprawdza samo
    // zapytanie, bo wysyłka mogła się właśnie potwierdzić.
    bumpWhen: exists(
      db
        .select({ id: media.id })
        .from(media)
        .where(
          and(eq(media.id, record.id), notInArray(media.status, UNFINISHED)),
        ),
    ),
  });
  return deleted
    ? new Response(null, { status: 204 })
    : deleteFailed("Nie udało się usunąć pliku. Spróbuj ponownie.");
}
