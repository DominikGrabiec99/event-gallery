import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { events, type EventRecord } from "@/lib/db/schema";
import type { CreateEventInput, EventSettings } from "@/lib/validation/events";
import { generateToken, slugify } from "./ref";

export function listEvents(db: Db): Promise<EventRecord[]> {
  return db.select().from(events).orderBy(desc(events.createdAt));
}

export async function getEventById(
  db: Db,
  id: string,
): Promise<EventRecord | null> {
  const [event] = await db.select().from(events).where(eq(events.id, id));
  return event ?? null;
}

export async function getEventByToken(
  db: Db,
  token: string,
): Promise<EventRecord | null> {
  const [event] = await db.select().from(events).where(eq(events.token, token));
  return event ?? null;
}

export async function createEvent(
  db: Db,
  input: CreateEventInput,
): Promise<EventRecord> {
  const [event] = await db
    .insert(events)
    .values({
      id: crypto.randomUUID(),
      slug: slugify(input.name),
      token: generateToken(),
      name: input.name,
      type: input.type,
      eventDate: input.eventDate ?? null,
      status: input.intent,
      allowDownload: input.allowDownload,
    })
    .returning();
  return event;
}

/** Nowy token = nowy link; stare linki i wydrukowane kody QR przestają działać. */
export async function rotateEventToken(db: Db, id: string): Promise<void> {
  await db
    .update(events)
    .set({ token: generateToken() })
    .where(eq(events.id, id));
}

export async function activateEvent(db: Db, id: string): Promise<void> {
  await db.update(events).set({ status: "active" }).where(eq(events.id, id));
}

/** Zapisuje ustawienia; slug i token (link gościa) zostają bez zmian. */
export async function updateEventSettings(
  db: Db,
  { id, eventDate, ...settings }: EventSettings,
): Promise<void> {
  await db
    .update(events)
    .set({
      ...settings,
      eventDate: eventDate ?? null,
      // Zmiana podpisów autorów dotyczy już wczytanych list gości.
      contentRevision: sql`${events.contentRevision} + (${events.showAuthor} <> ${settings.showAuthor ? 1 : 0})`,
    })
    .where(eq(events.id, id));
}
