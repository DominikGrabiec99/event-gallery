/** Limit nieudanych prób wpisania hasła wydarzenia. */
import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { passwordAttempts } from "@/lib/db/schema";

const HOUR_MS = 60 * 60 * 1000;
/**
 * Na sieć dużo, bo cała sala ma jeden adres IP; na wydarzenie — przeciw
 * zgadywaniu z wielu adresów.
 */
export const ATTEMPT_LIMITS = {
  network: { max: 60, windowMs: 15 * 60 * 1000 },
  event: { max: 500, windowMs: HOUR_MS },
} as const;

/**
 * Zapisuje próbę przed sprawdzeniem hasła. Liczenie i zapis to jedno
 * polecenie SQL, więc równoległe żądania nie przeskoczą limitu.
 * null = limit wyczerpany (takiej próby nie zapisujemy).
 */
export async function reserveAttempt(
  db: Db,
  eventId: string,
  networkHash: string,
  now: number,
): Promise<string | null> {
  await db
    .delete(passwordAttempts)
    .where(lte(passwordAttempts.createdAt, now - HOUR_MS));

  const recent = (
    column:
      typeof passwordAttempts.eventId | typeof passwordAttempts.networkHash,
    value: string,
    windowMs: number,
  ) =>
    sql`(select count(*) from ${passwordAttempts} where ${and(
      eq(column, value),
      gt(passwordAttempts.createdAt, now - windowMs),
    )})`;
  const { network, event } = ATTEMPT_LIMITS;
  const id = crypto.randomUUID();
  const inserted = await db.all(sql`
    insert into ${passwordAttempts} (id, event_id, network_hash, created_at)
    select ${id}, ${eventId}, ${networkHash}, ${now}
    where ${recent(passwordAttempts.networkHash, networkHash, network.windowMs)} < ${network.max}
      and ${recent(passwordAttempts.eventId, eventId, event.windowMs)} < ${event.max}
    returning id
  `);
  return inserted.length ? id : null;
}

/** Udana próba nie zużywa limitu. */
export async function releaseAttempt(db: Db, id: string): Promise<void> {
  await db.delete(passwordAttempts).where(eq(passwordAttempts.id, id));
}
