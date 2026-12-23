import { readdirSync, readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import { eventColumns } from "@/features/events/queries";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { events, media, wishes } from "@/lib/db/schema";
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
  const db: Db = drizzle(d1, { schema });
  return { db, dispose: () => platform.dispose() };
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
