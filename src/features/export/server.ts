import { and, count, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { requireAdmin } from "@/features/admin/auth";
import { recordFilename, toDownloadFile } from "@/features/download/server";
import { getEventById } from "@/features/events/queries";
import { latestPerWish } from "@/features/wishes/server";
import { apiError } from "@/lib/api/errors";
import { getDb, type Db } from "@/lib/db/client";
import { chunkIds } from "@/lib/db/queries/content";
import { feedConditions, feedOrder } from "@/lib/db/queries/feed";
import {
  media,
  wishes,
  type EventRecord,
  type MediaRecord,
  type WishRecord,
} from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format/date";
import type { StorageAdapter } from "@/lib/storage/types";
import { sha256Hex } from "@/lib/utils/hex";
import { idSchema } from "@/lib/validation/common";
import {
  EXPORT_PAGE_SIZE,
  type ExportFilesPage,
  type ExportLinksResponse,
} from "@/lib/validation/export";
import { encodeCursor, type FeedCursor } from "@/lib/validation/feed";
import {
  MODERATION_STATUSES,
  type ModerationStatus,
} from "@/lib/validation/moderation";
import { WISHES_FOLDER } from "./paths";

/**
 * Wspólne dla tras eksportu: dostęp admina, istniejące wydarzenie (inaczej
 * JSON 404) i odpowiedź bez cache.
 */
export function exportRoute(
  handle: (event: EventRecord, request: Request) => Promise<Response>,
) {
  return async (
    request: Request,
    { params }: { params: Promise<{ id: string }> },
  ): Promise<Response> => {
    await requireAdmin();
    const { id } = await params;
    const event = idSchema.safeParse(id).success
      ? await getEventById(getDb(), id)
      : null;
    const response =
      event && event.deletingAt === null
        ? await handle(event, request)
        : apiError(404, "EVENT_NOT_FOUND", "Nie znaleziono wydarzenia.");
    response.headers.set("cache-control", "no-store");
    return response;
  };
}

const STATUS_FOLDERS: Record<ModerationStatus, string> = {
  visible: "",
  pending: "oczekujace/",
  hidden: "ukryte/",
};

function exportedStatuses(unpublished: boolean): ModerationStatus[] {
  return unpublished ? [...MODERATION_STATUSES] : ["visible"];
}

/**
 * Pliki objęte eksportem (wymaga złączenia z `wishes`). O załączniku wpisu
 * decyduje status wpisu; szkice i niedokończone wysyłki odpadają.
 */
function exportConditions(
  event: Pick<EventRecord, "id">,
  unpublished: boolean,
) {
  const statuses = exportedStatuses(unpublished);
  return [
    eq(media.eventId, event.id),
    inArray(media.status, [...MODERATION_STATUSES]),
    or(
      and(isNull(media.wishId), inArray(media.status, statuses)),
      inArray(wishes.status, statuses),
    )!,
  ];
}

/** Ile plików obejmuje pełny eksport (z ukrytymi i oczekującymi). */
export async function countExportFiles(
  db: Db,
  eventId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(media)
    .leftJoin(wishes, eq(media.wishId, wishes.id))
    .where(and(...exportConditions({ id: eventId }, true)));
  return row.count;
}

/** Folder i autor pliku w archiwum (autor zawsze, także bez podpisów u gości). */
function archiveEntry(record: MediaRecord, wish: WishRecord | null) {
  // Szkice nie trafiają do eksportu (`exportConditions`).
  const status = (wish ?? record).status as ModerationStatus;
  return {
    folder: `${wish ? WISHES_FOLDER : ""}${STATUS_FOLDERS[status]}`,
    authorName: (wish ?? record).guestName,
  };
}

/** Strona listy plików od najstarszych (akceptacja nie zmienia kolejności). */
export async function listExportFiles(
  db: Db,
  event: EventRecord,
  { unpublished, cursor }: { unpublished: boolean; cursor?: FeedCursor },
  pageSize = EXPORT_PAGE_SIZE,
): Promise<ExportFilesPage> {
  const columns = { publishedAt: media.createdAt, id: media.id };
  const order = { ascending: true };
  const records = await db
    .select({
      id: media.id,
      sizeBytes: media.sizeBytes,
      createdAt: media.createdAt,
    })
    .from(media)
    .leftJoin(wishes, eq(media.wishId, wishes.id))
    .where(
      and(
        ...exportConditions(event, unpublished),
        ...feedConditions(columns, { cursor }, order),
      ),
    )
    .orderBy(...feedOrder(columns, order))
    .limit(pageSize + 1);
  const page = records.slice(0, pageSize);
  const last = page.at(-1);
  return {
    items: page.map(({ id, sizeBytes }) => ({ id, sizeBytes })),
    nextCursor:
      records.length > pageSize && last
        ? encodeCursor({ id: last.id, publishedAt: last.createdAt })
        : null,
  };
}

export async function listExportLinks(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  {
    mediaIds,
    includeUnpublished,
  }: { mediaIds: string[]; includeUnpublished: boolean },
): Promise<ExportLinksResponse> {
  const requested = [...new Set(mediaIds)];
  const found = new Map<
    string,
    { record: MediaRecord; wish: WishRecord | null }
  >();
  for (const ids of chunkIds(requested)) {
    const rows = await db
      .select()
      .from(media)
      .leftJoin(wishes, eq(media.wishId, wishes.id))
      .where(
        and(
          ...exportConditions(event, includeUnpublished),
          inArray(media.id, ids),
        ),
      );
    for (const row of rows) {
      found.set(row.media.id, { record: row.media, wish: row.wishes });
    }
  }
  return {
    files: await Promise.all(
      requested
        .flatMap((id) => found.get(id) ?? [])
        .map(async ({ record, wish }) => {
          const entry = archiveEntry(record, wish);
          return {
            ...(await toDownloadFile(storage, record, entry)),
            author: entry.authorName,
          };
        }),
    ),
    missingIds: requested.filter((id) => !found.has(id)),
  };
}

const SECTION_TITLES: Record<ModerationStatus, string> = {
  visible: "Wpisy widoczne w księdze",
  pending: "Wpisy oczekujące na akceptację",
  hidden: "Wpisy ukryte",
};

/**
 * Wpisy z załącznikami w jednym zapytaniu: spójna migawka i jedno zapytanie D1
 * bez względu na liczbę wpisów.
 */
export async function readGuestbook(db: Db, event: EventRecord) {
  const rows = await db
    .select()
    .from(wishes)
    .leftJoin(
      media,
      and(
        eq(media.wishId, wishes.id),
        inArray(media.status, [...MODERATION_STATUSES]),
      ),
    )
    .where(and(eq(wishes.eventId, event.id), ne(wishes.status, "draft")))
    .orderBy(wishes.createdAt, wishes.id);
  return {
    records: [
      ...new Map(rows.map((row) => [row.wishes.id, row.wishes])).values(),
    ],
    attachments: latestPerWish(rows.flatMap((row) => row.media ?? [])),
  };
}

/** `wpisy.txt`: chronologicznie, w sekcjach według statusu; BOM i CRLF dla Windows. */
function renderWishesText(
  event: EventRecord,
  { records, attachments }: Awaited<ReturnType<typeof readGuestbook>>,
  unpublished: boolean,
): string {
  // Kolejność sekcji jak w `SECTION_TITLES`: najpierw widoczne.
  const exported = exportedStatuses(unpublished);
  const statuses = (Object.keys(SECTION_TITLES) as ModerationStatus[]).filter(
    (status) => exported.includes(status),
  );

  const sections = statuses.flatMap((status) => {
    const entries = records
      .filter((wish) => wish.status === status)
      .map((wish) => {
        const lines = [
          wish.guestName,
          formatDateTime(wish.createdAt),
          "",
          wish.body,
        ];
        const attachment = attachments.get(wish.id);
        if (attachment) {
          const { folder, authorName } = archiveEntry(attachment, wish);
          lines.push(
            "",
            `Załącznik: ${folder}${recordFilename(attachment, authorName)}`,
          );
        }
        return lines.join("\n");
      });
    return entries.length
      ? [`=== ${SECTION_TITLES[status]} (${entries.length}) ===`, ...entries]
      : [];
  });

  const text = [
    `Księga gości: ${event.name}`,
    ...(sections.length ? sections : ["Brak wpisów."]),
  ].join("\n\n----------\n\n");
  return `\uFEFF${text}\n`.replace(/\r\n|\r|\n/g, "\r\n");
}

/**
 * `wpisy.txt` ze skrótami: własnego zakresu, a przy pełnym także samych
 * widocznych (pełny spis je obejmuje). Skrót treści zmienia się po dodaniu,
 * edycji, usunięciu, ukryciu i zatwierdzeniu wpisu.
 */
export async function exportWishes(
  db: Db,
  event: EventRecord,
  unpublished: boolean,
): Promise<{ text: string; stamps: string[] }> {
  // Oba teksty z jednego odczytu: skrót nie może obejmować wpisu spoza pliku.
  const guestbook = await readGuestbook(db, event);
  const text = renderWishesText(event, guestbook, unpublished);
  const covered = unpublished
    ? [text, renderWishesText(event, guestbook, false)]
    : [text];
  return { text, stamps: await Promise.all(covered.map(sha256Hex)) };
}

/** Skrót spisu, jaki powstałby teraz w wybranym zakresie, i liczba wpisów. */
export async function wishesSummary(
  db: Db,
  event: EventRecord,
  unpublished: boolean,
): Promise<{ wishesStamp: string; wishesCount: number }> {
  const guestbook = await readGuestbook(db, event);
  const exported = exportedStatuses(unpublished);
  return {
    wishesStamp: await sha256Hex(
      renderWishesText(event, guestbook, unpublished),
    ),
    wishesCount: guestbook.records.filter((wish) =>
      exported.includes(wish.status as ModerationStatus),
    ).length,
  };
}
