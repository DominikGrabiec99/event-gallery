import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getApiEvent } from "@/features/events/api";
import { isUploadOpen } from "@/features/events/guest";
import { toGalleryItem } from "@/features/gallery/server";
import { apiError, deleteFailed } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import {
  bumpRevision,
  chunkIds,
  deleteContent,
  runBatch,
} from "@/lib/db/queries/content";
import {
  FEED_FETCH_LIMIT,
  feedConditions,
  feedOrder,
  toFeedPage,
} from "@/lib/db/queries/feed";
import {
  media,
  wishes,
  type EventRecord,
  type MediaRecord,
  type WishRecord,
} from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import { idSchema } from "@/lib/validation/common";
import {
  checkWishBody,
  WISH_EDIT_WINDOW_MS,
  type CreateWishInput,
  type WishesPage,
  type WishesQuery,
  type WishItem,
} from "@/lib/validation/wishes";

const HOUR_MS = 60 * 60 * 1000;

export function wishNotFound(): Response {
  return apiError(404, "WISH_NOT_FOUND", "Nie znaleziono wpisu.");
}

/** Wydarzenie z włączoną księgą gości; `write` = dodatkowo dodawanie otwarte. */
export async function getGuestbookEvent(
  db: Db,
  token: string,
  mode: "read" | "write",
): Promise<EventRecord | Response> {
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;
  if (!event.guestbookEnabled) {
    return apiError(403, "GUESTBOOK_DISABLED", "Księga gości jest wyłączona.");
  }
  if (mode === "write" && !isUploadOpen(event)) {
    return apiError(403, "UPLOAD_CLOSED", "Dodawanie wpisów jest zamknięte.");
  }
  return event;
}

/** Status wpisu po publikacji — z akceptacją organizatora albo od razu widoczny. */
function publishedStatus(event: EventRecord): "pending" | "visible" {
  return event.requireApproval ? "pending" : "visible";
}

function editableUntil(wish: WishRecord): number {
  return wish.createdAt + WISH_EDIT_WINDOW_MS;
}

/** Najnowszy wysłany załącznik każdego wpisu (ponowienia mogą zostawić starsze rekordy). */
export async function attachmentsFor(
  db: Db,
  wishIds: string[],
  statuses: MediaRecord["status"][] = ["visible", "pending"],
): Promise<Map<string, MediaRecord>> {
  const records: MediaRecord[] = [];
  for (const ids of chunkIds(wishIds)) {
    records.push(
      ...(await db
        .select()
        .from(media)
        .where(
          and(inArray(media.wishId, ids), inArray(media.status, statuses)),
        )),
    );
  }
  return latestPerWish(records);
}

export function latestPerWish(
  records: readonly MediaRecord[],
): Map<string, MediaRecord> {
  const byWish = new Map<string, MediaRecord>();
  for (const record of records) {
    const current = byWish.get(record.wishId!);
    if (!current || (record.publishedAt ?? 0) > (current.publishedAt ?? 0)) {
      byWish.set(record.wishId!, record);
    }
  }
  return byWish;
}

export async function listWishes(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  query: WishesQuery,
): Promise<WishesPage> {
  const visibility: SQL = query.guestId
    ? // Własne wpisy autor widzi także przed akceptacją organizatora.
      or(
        eq(wishes.status, "visible"),
        and(eq(wishes.guestId, query.guestId), eq(wishes.status, "pending")),
      )!
    : eq(wishes.status, "visible");

  const records = await db
    .select()
    .from(wishes)
    .where(
      and(
        eq(wishes.eventId, event.id),
        isNotNull(wishes.publishedAt),
        visibility,
        ...feedConditions(wishes, query),
      ),
    )
    .orderBy(...feedOrder(wishes))
    .limit(FEED_FETCH_LIMIT);

  const attachments = await attachmentsFor(
    db,
    records.map((record) => record.id),
  );
  return toFeedPage(
    records,
    (wish) =>
      toWishItem(wish, attachments.get(wish.id), event, storage, query.guestId),
    event.contentRevision,
  );
}

/**
 * Wpis pod własnym adresem (z kodu QR w wydrukowanej księdze): tylko widoczny,
 * z tego wydarzenia i przy włączonej księdze. Oczekującego nie widzi tu nawet
 * autor.
 */
export async function getVisibleWish(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  wishId: string,
): Promise<WishItem | null> {
  if (!event.guestbookEnabled || !idSchema.safeParse(wishId).success) {
    return null;
  }
  const [wish] = await db
    .select()
    .from(wishes)
    .where(
      and(
        eq(wishes.id, wishId),
        eq(wishes.eventId, event.id),
        eq(wishes.status, "visible"),
      ),
    );
  if (!wish) return null;
  const attachments = await attachmentsFor(db, [wish.id]);
  return toWishItem(wish, attachments.get(wish.id), event, storage, undefined);
}

export async function toWishItem(
  wish: WishRecord,
  attachment: MediaRecord | undefined,
  event: Pick<EventRecord, "showAuthor">,
  storage: StorageAdapter,
  guestId: string | undefined,
): Promise<WishItem> {
  const mine = guestId !== undefined && wish.guestId === guestId;
  return {
    id: wish.id,
    guestName: wish.guestName,
    body: wish.body,
    status: wish.status,
    addedAt: wish.createdAt,
    publishedAt: wish.publishedAt ?? wish.createdAt,
    edited: wish.updatedAt !== null,
    mine,
    editableUntil: mine ? editableUntil(wish) : null,
    attachment: attachment
      ? await toGalleryItem(attachment, event, storage, guestId)
      : null,
  };
}

function wishTooLong(body: string, maxChars: number): Response | null {
  const message = checkWishBody(body, maxChars);
  return message ? apiError(400, "WISH_TOO_LONG", message, "body") : null;
}

export async function createWish(
  db: Db,
  event: EventRecord,
  input: CreateWishInput,
  now = Date.now(),
): Promise<{ wishId: string; status: WishRecord["status"] } | Response> {
  const existing = input.wishId ? await findWish(db, input.wishId) : null;
  // Przed limitami: ponowienie po zgubionej odpowiedzi nic nie dodaje.
  if (existing) return resubmitWish(db, event, existing, input, now);

  const tooLong = wishTooLong(input.body, event.limits.wishMaxChars);
  if (tooLong) return tooLong;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(wishes)
    .where(
      and(
        eq(wishes.eventId, event.id),
        eq(wishes.guestId, input.guestId),
        gt(wishes.createdAt, now - HOUR_MS),
      ),
    );
  if (count >= event.limits.wishesPerGuestHour) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Dodano bardzo dużo wpisów. Spróbuj ponownie za chwilę.",
    );
  }

  const wishId = input.wishId ?? crypto.randomUUID();
  const status = input.withAttachment ? "draft" : publishedStatus(event);
  const inserted = await db
    .insert(wishes)
    .values({
      id: wishId,
      eventId: event.id,
      guestId: input.guestId,
      guestName: input.guestName,
      body: input.body,
      status,
      publishedAt: status === "draft" ? null : now,
    })
    .onConflictDoNothing()
    .returning({ id: wishes.id });
  // Równoległe wysłanie tego samego wpisu było pierwsze.
  if (inserted.length === 0) return createWish(db, event, input, now);
  return { wishId, status };
}

async function findWish(db: Db, wishId: string): Promise<WishRecord | null> {
  const [wish] = await db.select().from(wishes).where(eq(wishes.id, wishId));
  return wish ?? null;
}

/**
 * Wpis o tym identyfikatorze już jest: własny z tą samą treścią zwracamy,
 * z inną poprawiamy (jak edycja), cudzego nie zdradzamy.
 */
async function resubmitWish(
  db: Db,
  event: EventRecord,
  wish: WishRecord,
  input: CreateWishInput,
  now: number,
): Promise<{ wishId: string; status: WishRecord["status"] } | Response> {
  if (wish.eventId !== event.id || wish.guestId !== input.guestId) {
    return wishNotFound();
  }
  if (wish.body === input.body && wish.guestName === input.guestName) {
    return { wishId: wish.id, status: wish.status };
  }
  const response = await updateWish(db, event, wish.id, input, now);
  if (!response.ok) return response;
  const { status } = (await response.json()) as {
    status: WishRecord["status"];
  };
  return { wishId: wish.id, status };
}

async function findOwnWish(
  db: Db,
  event: EventRecord,
  wishId: string,
  guestId: string,
): Promise<WishRecord | null> {
  const [wish] = await db
    .select()
    .from(wishes)
    .where(
      and(
        eq(wishes.id, wishId),
        eq(wishes.eventId, event.id),
        eq(wishes.guestId, guestId),
      ),
    );
  return wish ?? null;
}

/**
 * Sprawdza przy rejestracji uploadu, czy wpis-szkic może dostać plik. Wpis ma
 * najwyżej jeden załącznik: ponowienie zastępuje niedokończony (oznaczany jako
 * `failed`), a dosłany już plik blokuje kolejny.
 */
export async function reserveAttachment(
  db: Db,
  event: EventRecord,
  wishId: string,
  guestId: string,
): Promise<Response | null> {
  const wish = await findOwnWish(db, event, wishId, guestId);
  if (wish?.status !== "draft") {
    return apiError(
      404,
      "WISH_NOT_FOUND",
      "Nie znaleziono wpisu dla załącznika.",
    );
  }
  const records = await db.select().from(media).where(eq(media.wishId, wishId));
  if (records.some((r) => r.status !== "uploading" && r.status !== "failed")) {
    return apiError(409, "ATTACHMENT_EXISTS", "Ten wpis ma już załącznik.");
  }
  await db
    .update(media)
    .set({ status: "failed" })
    .where(and(eq(media.wishId, wishId), eq(media.status, "uploading")));
  return null;
}

/**
 * Publikuje wpis-szkic (po wysłaniu załącznika albo „bez załącznika”).
 * Niezatwierdzony załącznik (`pending`) nie może stać się widoczny razem
 * z wpisem, więc wtedy wpis też czeka na organizatora.
 */
export async function publishDraftWish(
  db: Db,
  event: EventRecord,
  wishId: string,
  attachment?: MediaRecord["status"],
) {
  const status = attachment === "pending" ? "pending" : publishedStatus(event);
  await db
    .update(wishes)
    .set({ status, publishedAt: Date.now() })
    .where(and(eq(wishes.id, wishId), eq(wishes.status, "draft")));
}

/** Gość publikuje swój szkic bez załącznika (np. film był za długi). */
export async function publishWithoutAttachment(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  wishId: string,
  guestId: string,
): Promise<Response> {
  const wish = await findOwnWish(db, event, wishId, guestId);
  if (!wish) return wishNotFound();
  // Już opublikowany (np. ponowienie po zgubionej odpowiedzi) — nic do zrobienia.
  if (wish.status === "draft") {
    const unfinished = await db
      .select()
      .from(media)
      .where(
        and(
          eq(media.wishId, wishId),
          inArray(media.status, ["uploading", "failed"]),
        ),
      );
    const deleted = await deleteContent(db, storage, {
      eventId: event.id,
      media: unfinished,
      bumpWhen: false,
    });
    if (!deleted) {
      return deleteFailed("Nie udało się opublikować wpisu. Spróbuj ponownie.");
    }
    await publishDraftWish(db, event, wishId);
  }
  return new Response(null, { status: 204 });
}

function editWindowClosed(): Response {
  return apiError(
    403,
    "EDIT_WINDOW_CLOSED",
    "Wpis można poprawić lub usunąć tylko przez 15 minut od dodania.",
  );
}

/**
 * Autor poprawia treść. Przy akceptacji organizatora widoczny wpis (razem
 * z załącznikiem) wraca do oczekujących; ukryty zostaje ukryty.
 */
export async function updateWish(
  db: Db,
  event: EventRecord,
  wishId: string,
  input: { guestId: string; body: string; guestName?: string },
  now = Date.now(),
): Promise<Response> {
  const wish = await findOwnWish(db, event, wishId, input.guestId);
  if (!wish) return wishNotFound();
  if (now > editableUntil(wish)) return editWindowClosed();
  // Wpis sprzed obniżenia limitu można poprawiać, byle go nie wydłużać.
  const tooLong = wishTooLong(
    input.body,
    Math.max(event.limits.wishMaxChars, wish.body.length),
  );
  if (tooLong) return tooLong;

  // Warunek w SQL, bo organizator mógł w międzyczasie ukryć wpis.
  const stillVisible = sql`exists (select 1 from ${wishes} where ${wishes.id} = ${wishId} and ${wishes.status} = 'visible')`;
  await runBatch(db, [
    bumpRevision(db, event.id, stillVisible),
    ...(event.requireApproval
      ? [
          db
            .update(media)
            .set({ status: "pending" })
            .where(
              and(
                eq(media.wishId, wishId),
                eq(media.status, "visible"),
                stillVisible,
              ),
            ),
          db
            .update(wishes)
            .set({ status: "pending" })
            .where(and(eq(wishes.id, wishId), eq(wishes.status, "visible"))),
        ]
      : []),
    db
      .update(wishes)
      // Podpis (`undefined` go nie rusza) zmienia tylko ponowione wysłanie.
      .set({ body: input.body, guestName: input.guestName, updatedAt: now })
      .where(eq(wishes.id, wishId)),
  ]);
  const [updated] = await db
    .select({ status: wishes.status })
    .from(wishes)
    .where(eq(wishes.id, wishId));
  return updated ? Response.json({ status: updated.status }) : wishNotFound();
}

export async function deleteWish(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  wishId: string,
  guestId: string,
  now = Date.now(),
): Promise<Response> {
  const wish = await findOwnWish(db, event, wishId, guestId);
  if (!wish) return wishNotFound();
  // Nieopublikowany szkic autor może usunąć zawsze.
  if (wish.status !== "draft" && now > editableUntil(wish)) {
    return editWindowClosed();
  }
  const deleted = await deleteContent(db, storage, {
    eventId: event.id,
    media: await db.select().from(media).where(eq(media.wishId, wishId)),
    wishIds: [wishId],
    // Szkicu nikt poza autorem nie widział.
    bumpWhen: sql`exists (select 1 from ${wishes} where ${wishes.id} = ${wishId} and ${wishes.status} <> 'draft')`,
  });
  return deleted
    ? new Response(null, { status: 204 })
    : deleteFailed("Nie udało się usunąć wpisu. Spróbuj ponownie.");
}
