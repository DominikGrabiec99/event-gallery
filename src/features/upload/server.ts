import { and, eq, gt, sql, type SQL } from "drizzle-orm";
import { isUploadOpen } from "@/features/events/guest";
import { getApiEvent } from "@/features/events/api";
import { publishDraftWish, reserveAttachment } from "@/features/wishes/server";
import { apiError, mediaNotFound } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { findClientUpload, findGuestMedia } from "@/lib/db/queries/media";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import { originalKey, THUMB_MIME, thumbKey } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  checkMediaFile,
  mediaKind,
  type CreateUploadInput,
  type UploadTargetsResponse,
} from "@/lib/validation/media";
import { uploadLimits } from "@/lib/validation/limits";

const HOUR_MS = 60 * 60 * 1000;

/** Wydarzenie przyjmujące pliki albo gotowa odpowiedź błędu. */
export async function getUploadEvent(
  db: Db,
  token: string,
): Promise<EventRecord | Response> {
  const event = await getApiEvent(db, token);
  if (event instanceof Response) return event;
  if (!isUploadOpen(event)) {
    return apiError(403, "UPLOAD_CLOSED", "Dodawanie plików jest zamknięte.");
  }
  return event;
}

async function countRecentUploads(
  db: Db,
  condition: SQL | undefined,
  now: number,
): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(media)
    .where(and(gt(media.createdAt, now - HOUR_MS), condition));
  return count;
}

/**
 * Limity godzinowe wydarzenia: na gościa i na sieć. `guest_id` jest wspólny
 * dla wszystkich wydarzeń w przeglądarce, stąd warunek na wydarzenie; skrót
 * sieci zawiera już jego id.
 */
async function isRateLimited(
  db: Db,
  event: EventRecord,
  guestId: string,
  uploaderHash: string,
  now: number,
): Promise<boolean> {
  const byGuest = and(eq(media.eventId, event.id), eq(media.guestId, guestId));
  return (
    (await countRecentUploads(db, byGuest, now)) >=
      event.limits.uploadsPerGuestHour ||
    (await countRecentUploads(db, eq(media.uploaderHash, uploaderHash), now)) >=
      event.limits.uploadsPerNetworkHour
  );
}

/** Adresy wysyłki oryginału i (opcjonalnie) miniatury zarejestrowanego pliku. */
async function uploadTargets(
  storage: StorageAdapter,
  record: Pick<MediaRecord, "id" | "eventId" | "originalKey">,
  input: CreateUploadInput,
): Promise<UploadTargetsResponse> {
  return {
    mediaId: record.id,
    done: false,
    original: await storage.createUploadTarget(record.originalKey, {
      mime: input.mime,
      sizeBytes: input.sizeBytes,
    }),
    thumb: input.thumbSizeBytes
      ? await storage.createUploadTarget(thumbKey(record.eventId, record.id), {
          mime: THUMB_MIME,
          sizeBytes: input.thumbSizeBytes,
        })
      : null,
  };
}

/** Przyjęty plik (galeria, moderacja albo ukryty): jego treści nie wolno podmienić. */
function isAccepted(record: MediaRecord): boolean {
  return record.status !== "uploading" && record.status !== "failed";
}

/**
 * Ponowiona rejestracja niedokończonego pliku: ten sam rekord, bez limitu
 * godzinowego. Zastąpiony załącznik (`failed`) wraca, jeśli wpis go przyjmie.
 */
async function resumeUpload(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  record: MediaRecord,
  input: CreateUploadInput,
): Promise<UploadTargetsResponse | Response> {
  if (record.status === "failed") {
    if (record.wishId) {
      const refused = await reserveAttachment(
        db,
        event,
        record.wishId,
        input.guestId,
      );
      if (refused) return refused;
    }
    await db
      .update(media)
      .set({ status: "uploading" })
      .where(and(eq(media.id, record.id), eq(media.status, "failed")));
  }
  return uploadTargets(storage, record, input);
}

export async function createUpload(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  input: CreateUploadInput,
  uploaderHash: string,
  now = Date.now(),
): Promise<UploadTargetsResponse | Response> {
  const { clientUploadId, guestId } = input;
  const existing = clientUploadId
    ? await findClientUpload(db, {
        eventId: event.id,
        guestId,
        clientUploadId,
      })
    : null;
  if (
    existing &&
    (existing.sizeBytes !== input.sizeBytes || existing.mime !== input.mime)
  ) {
    return apiError(
      400,
      "UPLOAD_MISMATCH",
      "To nie jest ten sam plik. Dodaj go ponownie.",
    );
  }
  // Przed limitami: przyjęty plik zostaje, nawet gdy limit potem obniżono.
  if (existing && isAccepted(existing)) {
    // Plik mógł się zapisać, a publikacja wpisu nie.
    if (existing.wishId && existing.status !== "hidden") {
      await publishDraftWish(db, event, existing.wishId, existing.status);
    }
    return { mediaId: existing.id, done: true };
  }

  const problem = checkMediaFile(input, uploadLimits(event));
  if (problem) return apiError(400, problem.code, problem.message);
  if (existing) return resumeUpload(db, storage, event, existing, input);

  if (await isRateLimited(db, event, guestId, uploaderHash, now)) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Dodano bardzo dużo plików w krótkim czasie. Spróbuj ponownie za chwilę.",
    );
  }

  if (input.wishId) {
    const refused = await reserveAttachment(db, event, input.wishId, guestId);
    if (refused) return refused;
  }

  const mediaId = crypto.randomUUID();
  const original = originalKey(event.id, mediaId, input.mime);
  const inserted = await db
    .insert(media)
    .values({
      id: mediaId,
      eventId: event.id,
      kind: mediaKind(input.mime),
      originalKey: original,
      mime: input.mime,
      sizeBytes: input.sizeBytes,
      width: input.width ?? null,
      height: input.height ?? null,
      durationS: input.durationS ?? null,
      guestId,
      guestName: input.guestName || null,
      uploaderHash,
      wishId: input.wishId ?? null,
      clientUploadId: clientUploadId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: media.id });
  // Równoległa rejestracja tego samego pliku była pierwsza: dołączamy do niej.
  if (inserted.length === 0) {
    return createUpload(db, storage, event, input, uploaderHash, now);
  }

  return uploadTargets(
    storage,
    { id: mediaId, eventId: event.id, originalKey: original },
    input,
  );
}

function uploadIncomplete(): Response {
  return apiError(
    409,
    "UPLOAD_INCOMPLETE",
    "Plik nie dotarł w całości. Spróbuj wysłać go ponownie.",
  );
}

/**
 * Czy oryginał dotarł w całości, a jeśli tak, to pod jakim kluczem leży
 * miniatura (null = nie ma). null = pliku nie ma albo jest ucięty.
 */
export async function findArrivedUpload(
  storage: StorageAdapter,
  record: MediaRecord,
): Promise<{ thumbKey: string | null } | null> {
  const stored = await storage.head(record.originalKey);
  if (!stored || stored.sizeBytes !== record.sizeBytes) return null;
  const thumb = thumbKey(record.eventId, record.id);
  const hasThumb = (await storage.head(thumb)) !== null;
  return { thumbKey: hasThumb ? thumb : null };
}

/**
 * Potwierdza wysyłkę: oryginał musi istnieć w storage i mieć zadeklarowany
 * rozmiar. Miniatura jest opcjonalna (gdy jej brak, galeria pokaże zastępczy kafelek).
 */
export async function completeUpload(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  mediaId: string,
  guestId: string,
): Promise<{ status: MediaRecord["status"] } | Response> {
  const record = await findGuestMedia(db, {
    eventId: event.id,
    mediaId,
    guestId,
  });
  if (!record) return mediaNotFound();
  // Zastąpiony załącznik: „200” oznaczałoby dla przeglądarki sukces.
  if (record.status === "failed") return uploadIncomplete();
  // Potwierdzenie jest idempotentne: ponowione po zgubionej odpowiedzi nie tworzy duplikatu.
  if (record.status !== "uploading") {
    // Plik mógł się zapisać, a publikacja wpisu nie — ponowienie ją dokańcza.
    if (record.wishId && ["visible", "pending"].includes(record.status)) {
      await publishDraftWish(db, event, record.wishId, record.status);
    }
    return { status: record.status };
  }

  const arrived = await findArrivedUpload(storage, record);
  if (!arrived) return uploadIncomplete();

  const status = event.requireApproval ? "pending" : "visible";
  const updated = await db
    .update(media)
    .set({ status, thumbKey: arrived.thumbKey, publishedAt: Date.now() })
    .where(and(eq(media.id, mediaId), eq(media.status, "uploading")))
    .returning({ id: media.id });
  // Równoległe potwierdzenie było pierwsze (a plik mógł już zostać ukryty):
  // nie nadpisujemy, tylko odpowiadamy stanem z bazy.
  if (updated.length === 0) {
    return completeUpload(db, storage, event, mediaId, guestId);
  }
  // Załącznik wpisu dotarł — publikujemy wpis z księgi gości.
  if (record.wishId) await publishDraftWish(db, event, record.wishId);
  return { status };
}
