/**
 * Jedyne miejsce, które decyduje o dostępie gościa do wydarzenia (strony
 * i API) i jedyne, które czyta skrót hasła.
 */
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { hashNetwork } from "@/lib/api/network";
import type { Db } from "@/lib/db/client";
import { events, type EventRecord } from "@/lib/db/schema";
import { guestLimits, type GuestLimits } from "@/lib/validation/limits";
import { releaseAttempt, reserveAttempt } from "./attempts";
import {
  accessCookieName,
  createAccessToken,
  verifyAccessToken,
  verifyPassword,
} from "./password";
import { eventColumns } from "./queries";

/** Tyle o wydarzeniu wolno pokazać komuś, kto nie podał hasła. */
type LockedEvent = Pick<
  EventRecord,
  "id" | "token" | "name" | "type" | "retentionMonths"
> & {
  limits: GuestLimits;
};

export type GuestAccess =
  | { status: "missing" }
  | { status: "locked"; event: LockedEvent }
  | { status: "open"; event: EventRecord };

/** Jedyne dane wydarzenia dla stron widocznych także przed hasłem. */
export type EventNotice = Pick<
  EventRecord,
  "name" | "type" | "retentionMonths"
> & {
  /** Zawsze null, dopóki gość nie podał hasła. */
  contact: string | null;
  locked: boolean;
};

export function toEventNotice(
  access: Exclude<GuestAccess, { status: "missing" }>,
): EventNotice {
  const { name, type, retentionMonths } = access.event;
  return {
    name,
    type,
    retentionMonths,
    contact: access.status === "open" ? access.event.organizerContact : null,
    locked: access.status === "locked",
  };
}

/** Wydarzenie w trakcie usuwania jest dla gości jak nieznany link. */
async function findProtectedEvent(db: Db, token: string) {
  const [row] = await db
    .select({ ...eventColumns, passwordHash: events.passwordHash })
    .from(events)
    .where(and(eq(events.token, token), isNull(events.deletingAt)));
  if (!row) return null;
  const { passwordHash, ...event } = row;
  return { event, passwordHash };
}

export async function resolveGuestAccess(
  db: Db,
  token: string,
  readCookie: (name: string) => string | undefined,
  now = Date.now(),
): Promise<GuestAccess> {
  const found = await findProtectedEvent(db, token);
  if (!found) return { status: "missing" };
  const { event, passwordHash } = found;
  if (passwordHash === null) return { status: "open", event };

  const cookie = readCookie(accessCookieName(event.id));
  if (
    cookie &&
    (await verifyAccessToken(cookie, passwordHash, event.id, now))
  ) {
    return { status: "open", event };
  }
  const { name, type, retentionMonths } = event;
  return {
    status: "locked",
    event: {
      id: event.id,
      token: event.token,
      name,
      type,
      retentionMonths,
      limits: guestLimits(event),
    },
  };
}

/** Dostęp na podstawie ciasteczek bieżącego żądania. */
export async function resolveRequestAccess(
  db: Db,
  token: string,
): Promise<GuestAccess> {
  const cookieStore = await cookies();
  return resolveGuestAccess(db, token, (name) => cookieStore.get(name)?.value);
}

export type UnlockResult =
  | { status: "missing" | "rate_limited" | "wrong_password" }
  /** Bez `cookie`, gdy wydarzenie nie ma hasła. */
  | { status: "granted"; cookie?: { name: string; value: string } };

export async function unlockEvent(
  db: Db,
  token: string,
  {
    password,
    ip,
    hashSecret,
  }: { password: string; ip: string; hashSecret: string },
  now = Date.now(),
): Promise<UnlockResult> {
  const found = await findProtectedEvent(db, token);
  if (!found) return { status: "missing" };
  const { event, passwordHash } = found;
  if (passwordHash === null) return { status: "granted" };

  const attempt = await reserveAttempt(
    db,
    event.id,
    await hashNetwork(ip, event.id, hashSecret),
    now,
  );
  if (!attempt) return { status: "rate_limited" };
  const valid = await verifyPassword(password, passwordHash).catch(
    // Awaria sprawdzania nie może zużywać limitu gości.
    async (error: unknown) => {
      await releaseAttempt(db, attempt);
      throw error;
    },
  );
  if (!valid) {
    return { status: "wrong_password" };
  }
  await releaseAttempt(db, attempt);
  return {
    status: "granted",
    cookie: {
      name: accessCookieName(event.id),
      value: await createAccessToken(passwordHash, event.id, now),
    },
  };
}
