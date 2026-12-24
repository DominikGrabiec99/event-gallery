/**
 * Usuwanie całego wydarzenia. Nieodwracalne: najpierw znacznik `deletingAt`
 * (goście przestają widzieć wydarzenie), potem kroki, z których każdy robi
 * jedną porcję i można go bezpiecznie powtórzyć po przerwaniu.
 */
import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { events, media, passwordAttempts, wishes } from "@/lib/db/schema";
import { eventPrefix } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";
import { sameEventName, type DeleteEventInput } from "@/lib/validation/events";
import { MODERATION_STATUSES } from "@/lib/validation/moderation";

/** Najwięcej kluczy, jakie R2 listuje i usuwa jednym wywołaniem. */
const KEYS_PER_STEP = 1000;
const ROWS_PER_STEP = 500;

/** Ile plików i wpisów zniknie razem z wydarzeniem (bez niedokończonych). */
export async function countEventContent(
  db: Db,
  eventId: string,
): Promise<{ files: number; wishes: number }> {
  const [files] = await db
    .select({ count: count() })
    .from(media)
    .where(
      and(
        eq(media.eventId, eventId),
        inArray(media.status, [...MODERATION_STATUSES]),
      ),
    );
  const [written] = await db
    .select({ count: count() })
    .from(wishes)
    .where(and(eq(wishes.eventId, eventId), ne(wishes.status, "draft")));
  return { files: files.count, wishes: written.count };
}

/** false, gdy wydarzenia nie ma albo przepisana nazwa się nie zgadza. */
export async function startEventDeletion(
  db: Db,
  { id, name }: DeleteEventInput,
  now = Date.now(),
): Promise<boolean> {
  const [event] = await db
    .select({ name: events.name })
    .from(events)
    .where(eq(events.id, id));
  if (!event || !sameEventName(name, event.name)) return false;
  await db
    .update(events)
    // Ponowny start nie zmienia chwili rozpoczęcia.
    .set({ deletingAt: sql`coalesce(${events.deletingAt}, ${now})` })
    .where(eq(events.id, id));
  return true;
}

export type PurgeStep = { done: boolean; removed: number };

/**
 * Jedna porcja usuwania: pliki w storage, potem rekordy plików, wpisy i na
 * końcu samo wydarzenie. Każdy krok zaczyna od listy plików, więc wydarzenie
 * znika dopiero, gdy storage jest pusty. null = wydarzenie nie jest usuwane.
 */
export async function purgeEventStep(
  db: Db,
  storage: StorageAdapter,
  eventId: string,
): Promise<PurgeStep | null> {
  const [event] = await db
    .select({ deletingAt: events.deletingAt })
    .from(events)
    .where(eq(events.id, eventId));
  // Już usunięte, np. przez równoległy przebieg.
  if (!event) return { done: true, removed: 0 };
  if (event.deletingAt === null) return null;

  // Zawsze od początku: usunięte klucze wypadają z listy, więc bez kursora.
  const keys = await storage.listKeys(eventPrefix(eventId), KEYS_PER_STEP);
  if (keys.length > 0) {
    await storage.delete(keys);
    return { done: false, removed: keys.length };
  }

  for (const table of [media, wishes]) {
    const batch = db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.eventId, eventId))
      .limit(ROWS_PER_STEP);
    const removed = await db
      .delete(table)
      .where(and(eq(table.eventId, eventId), inArray(table.id, batch)))
      .returning({ id: table.id });
    if (removed.length > 0) return { done: false, removed: removed.length };
  }

  await db.batch([
    db.delete(passwordAttempts).where(eq(passwordAttempts.eventId, eventId)),
    db.delete(events).where(eq(events.id, eventId)),
  ]);
  return { done: true, removed: 0 };
}
