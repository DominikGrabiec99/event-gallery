import { and, eq, gt, sql } from "drizzle-orm";
import { isUploadOpen } from "@/features/events/guest";
import { getApiEvent } from "@/features/events/api";
import { publishDraftWish, reserveAttachment } from "@/features/wishes/server";
import { apiError, mediaNotFound } from "@/lib/api/errors";
import type { Db } from "@/lib/db/client";
import { findGuestMedia } from "@/lib/db/queries/media";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import { originalKey, THUMB_MIME, thumbKey } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";
import {
  checkMediaFile,
  mediaKind,
  type CreateUploadInput,
  type UploadTargetsResponse,
} from "@/lib/validation/media";

/**
 * Limity wysyłek na godzinę: osobno na gościa i na sieć. Na sieć wyższy, bo
 * goście na wspólnym Wi-Fi sali (albo za NAT operatora) mają ten sam adres IP.
 */
const UPLOADS_PER_HOUR = { guest: 300, network: 3_000 } as const;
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

/** SHA-256 z IP i id wydarzenia — do limitu wysyłek bez zapisywania adresu IP. */
export async function hashUploader(
  ip: string,
  eventId: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${ip}:${eventId}`),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

async function countRecentUploads(
  db: Db,
  condition: ReturnType<typeof eq>,
  now: number,
): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(media)
    .where(and(gt(media.createdAt, now - HOUR_MS), condition));
  return count;
}

async function isRateLimited(
  db: Db,
  guestId: string,
  uploaderHash: string,
  now: number,
): Promise<boolean> {
  return (
    (await countRecentUploads(db, eq(media.guestId, guestId), now)) >=
      UPLOADS_PER_HOUR.guest ||
    (await countRecentUploads(db, eq(media.uploaderHash, uploaderHash), now)) >=
      UPLOADS_PER_HOUR.network
  );
}

export async function createUpload(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  input: CreateUploadInput,
  uploaderHash: string,
  now = Date.now(),
): Promise<UploadTargetsResponse | Response> {
  const problem = checkMediaFile(input, {
    maxVideoSeconds: event.maxVideoSeconds,
  });
  if (problem) return apiError(400, problem.code, problem.message);

  if (await isRateLimited(db, input.guestId, uploaderHash, now)) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Dodano bardzo dużo plików w krótkim czasie. Spróbuj ponownie za chwilę.",
    );
  }

  if (input.wishId) {
    const refused = await reserveAttachment(
      db,
      event,
      input.wishId,
      input.guestId,
    );
    if (refused) return refused;
  }

  const mediaId = crypto.randomUUID();
  const original = originalKey(event.id, mediaId, input.mime);
  await db.insert(media).values({
    id: mediaId,
    eventId: event.id,
    kind: mediaKind(input.mime),
    originalKey: original,
    mime: input.mime,
    sizeBytes: input.sizeBytes,
    width: input.width ?? null,
    height: input.height ?? null,
    durationS: input.durationS ?? null,
    guestId: input.guestId,
    guestName: input.guestName || null,
    uploaderHash,
    wishId: input.wishId ?? null,
  });

  return {
    mediaId,
    original: await storage.createUploadTarget(original, {
      mime: input.mime,
      sizeBytes: input.sizeBytes,
    }),
    thumb: input.thumbSizeBytes
      ? await storage.createUploadTarget(thumbKey(event.id, mediaId), {
          mime: THUMB_MIME,
          sizeBytes: input.thumbSizeBytes,
        })
      : null,
  };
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
  // Potwierdzenie jest idempotentne: ponowione po zgubionej odpowiedzi nie tworzy duplikatu.
  if (record.status !== "uploading") {
    // Plik mógł się zapisać, a publikacja wpisu nie — ponowienie ją dokańcza.
    if (record.wishId && ["visible", "pending"].includes(record.status)) {
      await publishDraftWish(db, event, record.wishId);
    }
    return { status: record.status };
  }

  const stored = await storage.head(record.originalKey);
  if (!stored || stored.sizeBytes !== record.sizeBytes) {
    return apiError(
      409,
      "UPLOAD_INCOMPLETE",
      "Plik nie dotarł w całości. Spróbuj wysłać go ponownie.",
    );
  }

  const thumb = thumbKey(event.id, mediaId);
  const hasThumb = (await storage.head(thumb)) !== null;
  const status = event.requireApproval ? "pending" : "visible";
  const updated = await db
    .update(media)
    .set({ status, thumbKey: hasThumb ? thumb : null, publishedAt: Date.now() })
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
