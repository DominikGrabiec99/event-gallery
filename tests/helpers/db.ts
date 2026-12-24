import { readdirSync, readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { eventColumns } from "@/features/events/queries";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "@/lib/db/create";
import { events, media, wishes } from "@/lib/db/schema";
import { originalKey, thumbKey } from "@/lib/storage/keys";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { MemoryBucket } from "./memory-bucket";

const MIGRATIONS = new URL("../../drizzle/", import.meta.url);

/** Świeża D1 w pamięci ze wszystkimi migracjami (jak produkcja, z batchami). */
export async function createTestDb() {
  const platform = await getPlatformProxy<CloudflareEnv>({ persist: false });
  const d1 = platform.env.DB;
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql"));
  for (const file of files.sort()) {
    const sql = readFileSync(new URL(file, MIGRATIONS), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      await d1.prepare(statement).run();
    }
  }
  return { db: createDb(d1), d1, dispose: () => platform.dispose() };
}

export function createTestStorage() {
  const bucket = new MemoryBucket();
  return { bucket, storage: new LocalStorageAdapter(bucket) };
}

export async function seedEvent(
  db: Db,
  overrides: Partial<typeof events.$inferInsert> = {},
) {
  const id = crypto.randomUUID();
  const [event] = await db
    .insert(events)
    .values({
      id,
      slug: "test",
      token: id.replaceAll("-", "").slice(0, 10),
      name: "Test",
      type: "wedding",
      status: "active",
      ...overrides,
    })
    .returning(eventColumns);
  return event;
}

export type SeededEvent = Awaited<ReturnType<typeof seedEvent>>;

/** Plik z obiektami w buckecie (oryginał i miniatura). */
export async function seedMedia(
  db: Db,
  bucket: MemoryBucket,
  eventId: string,
  overrides: Partial<typeof media.$inferInsert> = {},
) {
  const id = crypto.randomUUID();
  const [record] = await db
    .insert(media)
    .values({
      id,
      eventId,
      kind: "photo",
      status: "visible",
      originalKey: `o/${id}.jpg`,
      thumbKey: `t/${id}.jpg`,
      mime: "image/jpeg",
      sizeBytes: 1000,
      guestId: crypto.randomUUID(),
      uploaderHash: "hash",
      publishedAt: 1_000,
      ...overrides,
    })
    .returning();
  await bucket.put(record.originalKey, new ArrayBuffer(1));
  if (record.thumbKey) await bucket.put(record.thumbKey, new ArrayBuffer(1));
  return record;
}

export async function seedWish(
  db: Db,
  eventId: string,
  overrides: Partial<typeof wishes.$inferInsert> = {},
) {
  const [record] = await db
    .insert(wishes)
    .values({
      id: crypto.randomUUID(),
      eventId,
      guestId: crypto.randomUUID(),
      guestName: "Ania",
      body: "Sto lat",
      status: "visible",
      publishedAt: 1_000,
      ...overrides,
    })
    .returning();
  return record;
}

/** Rozmiar zapisany w rekordzie z `seedUpload`. */
export const UPLOAD_SIZE = 4;

/**
 * Niedokończona wysyłka pod prawdziwymi kluczami, bez `thumbKey` (jak przed
 * potwierdzeniem); `stored` (bajty oryginału) i `thumb` to to, co dotarło.
 */
async function seedUpload(
  db: Db,
  bucket: MemoryBucket,
  eventId: string,
  {
    stored = 0,
    thumb = false,
    ...overrides
  }: Partial<typeof media.$inferInsert> & {
    createdAt: number;
    stored?: number;
    thumb?: boolean;
  },
) {
  const id = crypto.randomUUID();
  const [record] = await db
    .insert(media)
    .values({
      id,
      eventId,
      kind: "photo",
      status: "uploading",
      originalKey: originalKey(eventId, id, "image/jpeg"),
      mime: "image/jpeg",
      sizeBytes: UPLOAD_SIZE,
      guestId: "gosc",
      uploaderHash: "hash",
      ...overrides,
    })
    .returning();
  if (stored) await bucket.put(record.originalKey, new ArrayBuffer(stored));
  if (thumb) await bucket.put(thumbKey(eventId, id), new ArrayBuffer(1));
  return record;
}

async function mediaById(db: Db, id: string) {
  const [record] = await db.select().from(media).where(eq(media.id, id));
  return record;
}

/**
 * `seedUpload` i `mediaById` związane z bazą pliku testów; `createdAt` to
 * domyślna data rejestracji.
 */
export function uploadSeeder(
  ctx: { db: Db },
  bucket: MemoryBucket,
  createdAt: number,
) {
  return {
    upload: (
      event: { id: string },
      overrides: Partial<Parameters<typeof seedUpload>[3]> = {},
    ) => seedUpload(ctx.db, bucket, event.id, { createdAt, ...overrides }),
    byId: (id: string) => mediaById(ctx.db, id),
  };
}
