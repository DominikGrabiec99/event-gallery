import { desc, eq, getTableColumns, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { events, type EventRecord } from "@/lib/db/schema";
import type { CreateEventInput, EventSettings } from "@/lib/validation/events";
import {
  parseEventLimits,
  serializeEventLimits,
  splitLimits,
} from "@/lib/validation/limits";
import { generateToken, slugify } from "./ref";

const { passwordHash, limits, ...publicColumns } = getTableColumns(events);

/** Kolumny `EventRecord` — każdy odczyt wydarzenia bierze właśnie te. */
export const eventColumns = {
  ...publicColumns,
  hasPassword: sql<boolean>`${passwordHash} is not null`.mapWith(Boolean),
  // `coalesce`, bo Drizzle nie wywołuje `mapWith` dla null.
  limits: sql`coalesce(${limits}, '')`.mapWith(parseEventLimits),
};

export const EVENTS_PAGE_SIZE = 50;

/** Najpierw niedokończone usuwania (nie mogą utknąć na dalszej stronie), potem od najnowszych. */
export function listEvents(
  db: Db,
  { limit = EVENTS_PAGE_SIZE, offset = 0 } = {},
): Promise<EventRecord[]> {
  return db
    .select(eventColumns)
    .from(events)
    .orderBy(desc(isNotNull(events.deletingAt)), desc(events.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function getEventById(
  db: Db,
  id: string,
): Promise<EventRecord | null> {
  const [event] = await db
    .select(eventColumns)
    .from(events)
    .where(eq(events.id, id));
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
    .returning(eventColumns);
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
  { id, eventDate, ...input }: EventSettings,
): Promise<void> {
  const { limits, rest: settings } = splitLimits(input);
  await db
    .update(events)
    .set({
      ...settings,
      limits: serializeEventLimits(limits),
      eventDate: eventDate ?? null,
      // Zmiana podpisów autorów dotyczy już wczytanych list gości.
      contentRevision: sql`${events.contentRevision} + (${events.showAuthor} <> ${settings.showAuthor ? 1 : 0})`,
    })
    .where(eq(events.id, id));
}

/** Ustawia albo usuwa (null) hasło; false, gdy wydarzenia nie ma. */
export async function setEventPassword(
  db: Db,
  id: string,
  passwordHash: string | null,
): Promise<boolean> {
  const updated = await db
    .update(events)
    .set({ passwordHash })
    .where(eq(events.id, id))
    .returning({ id: events.id });
  return updated.length > 0;
}
