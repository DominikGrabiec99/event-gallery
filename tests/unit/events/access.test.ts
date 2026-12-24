import { eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  resolveGuestAccess,
  toEventNotice,
  unlockEvent,
} from "@/features/events/access";
import { ATTEMPT_LIMITS } from "@/features/events/attempts";
import { hashPassword } from "@/features/events/password";
import {
  getEventById,
  listEvents,
  setEventPassword,
} from "@/features/events/queries";
import { passwordAttempts } from "@/lib/db/schema";
import { createTestDb, seedEvent } from "../../helpers/db";

const PASSWORD = "tajne-haslo";
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let passwordHash: string;

beforeAll(async () => {
  ctx = await createTestDb();
  passwordHash = await hashPassword(PASSWORD);
});
afterAll(() => ctx.dispose());
beforeEach(async () => {
  await ctx.db.delete(passwordAttempts);
});

const seedProtected = () => seedEvent(ctx.db, { passwordHash });
const attemptsFor = (eventId: string) =>
  ctx.db
    .select()
    .from(passwordAttempts)
    .where(eq(passwordAttempts.eventId, eventId));
const unlock = (
  token: string,
  password = PASSWORD,
  ip = "203.0.113.1",
  now = NOW,
) => unlockEvent(ctx.db, token, { password, ip, hashSecret: "sekret" }, now);
const access = (token: string, cookies: Record<string, string> = {}) =>
  resolveGuestAccess(ctx.db, token, (name) => cookies[name], NOW);

/** Próby wstawione wprost, bez liczenia PBKDF2 setki razy. */
async function fillAttempts(
  eventId: string,
  count: number,
  networkHash: (index: number) => string,
  createdAt = NOW,
) {
  for (let start = 0; start < count; start += 20) {
    await ctx.db.insert(passwordAttempts).values(
      Array.from({ length: Math.min(20, count - start) }, (_, i) => ({
        id: crypto.randomUUID(),
        eventId,
        networkHash: networkHash(start + i),
        createdAt,
      })),
    );
  }
}

describe("resolveGuestAccess", () => {
  it("nieznany token to brak wydarzenia", async () => {
    expect(await access("brak000000")).toEqual({ status: "missing" });
  });

  it("bez hasła wpuszcza i nie oddaje kolumny ze skrótem", async () => {
    const event = await seedEvent(ctx.db);
    const result = await access(event.token);
    expect(result).toMatchObject({
      status: "open",
      event: { id: event.id, hasPassword: false },
    });
    expect(result).not.toHaveProperty("event.passwordHash");
  });

  it("z hasłem bez ciasteczka oddaje tylko dane ekranu hasła", async () => {
    const event = await seedProtected();
    expect(await access(event.token)).toEqual({
      status: "locked",
      event: {
        id: event.id,
        token: event.token,
        name: event.name,
        type: event.type,
        retentionMonths: 6,
        limits: {
          photoMb: 30,
          videoMb: 200,
          maxVideoSeconds: 60,
          wishMaxChars: 1000,
        },
      },
    });
  });

  it("ciasteczko po dobrym haśle otwiera, a po zmianie hasła przestaje", async () => {
    const event = await seedProtected();
    const result = await unlock(event.token);
    if (result.status !== "granted" || !result.cookie) throw new Error("brak");
    const cookies = { [result.cookie.name]: result.cookie.value };

    const open = await access(event.token, cookies);
    expect(open).toMatchObject({
      status: "open",
      event: { hasPassword: true },
    });
    expect(JSON.stringify(open)).not.toContain("pbkdf2");

    await setEventPassword(
      ctx.db,
      event.id,
      await hashPassword("inne-haslo-1"),
    );
    expect((await access(event.token, cookies)).status).toBe("locked");
    await setEventPassword(ctx.db, event.id, null);
    expect((await access(event.token)).status).toBe("open");
  });

  it("odczyty dla panelu też nie zawierają skrótu", async () => {
    const event = await seedProtected();
    for (const record of [
      await getEventById(ctx.db, event.id),
      ...(await listEvents(ctx.db)),
      event,
    ]) {
      expect(record).not.toHaveProperty("passwordHash");
    }
    expect(await getEventById(ctx.db, event.id)).toMatchObject({
      hasPassword: true,
    });
  });

  it("zapis hasła zgłasza brak wydarzenia", async () => {
    expect(await setEventPassword(ctx.db, crypto.randomUUID(), null)).toBe(
      false,
    );
  });
});

describe("usuwane wydarzenie i dane przed hasłem", () => {
  it("usuwane wydarzenie jest jak nieznany link, także przy haśle", async () => {
    const open = await seedEvent(ctx.db, { deletingAt: NOW });
    const locked = await seedEvent(ctx.db, { passwordHash, deletingAt: NOW });
    for (const event of [open, locked]) {
      expect(await access(event.token)).toEqual({ status: "missing" });
      expect(await unlock(event.token)).toEqual({ status: "missing" });
    }
  });

  it("przed hasłem strona prywatności nie dostaje kontaktu ani daty", async () => {
    const data = {
      organizerContact: "ania@example.com",
      eventDate: "2028-06-17",
      retentionMonths: 12,
    };
    const locked = await seedEvent(ctx.db, { ...data, passwordHash });
    const open = await seedEvent(ctx.db, data);
    const notice = async (token: string) => {
      const result = await access(token);
      if (result.status === "missing") throw new Error("brak");
      return toEventNotice(result);
    };
    const shared = { name: "Test", type: "wedding", retentionMonths: 12 };
    expect(await notice(locked.token)).toEqual({
      ...shared,
      contact: null,
      locked: true,
    });
    expect(await notice(open.token)).toEqual({
      ...shared,
      contact: "ania@example.com",
      locked: false,
    });
  });
});

describe("limit prób hasła", () => {
  const { network, event: perEvent } = ATTEMPT_LIMITS;

  it("sukces nie zużywa limitu, błędne hasło tak", async () => {
    const event = await seedProtected();
    expect((await unlock(event.token)).status).toBe("granted");
    expect(await attemptsFor(event.id)).toHaveLength(0);
    expect((await unlock(event.token, "zle-haslo")).status).toBe(
      "wrong_password",
    );
    const [attempt] = await attemptsFor(event.id);
    expect(attempt.networkHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("bez hasła w wydarzeniu nie daje ciasteczka i nie liczy prób", async () => {
    const event = await seedEvent(ctx.db);
    expect(await unlock(event.token)).toEqual({ status: "granted" });
    expect(await attemptsFor(event.id)).toHaveLength(0);
  });

  it("awaria sprawdzania zwalnia próbę i przekazuje błąd dalej", async () => {
    const event = await seedProtected();
    const derive = vi
      .spyOn(crypto.subtle, "deriveBits")
      .mockRejectedValueOnce(new Error("limit CPU"));
    await expect(unlock(event.token)).rejects.toThrow("limit CPU");
    expect(await attemptsFor(event.id)).toHaveLength(0);
    derive.mockRestore();
  });

  it("po 60 próbach blokuje sieć na 15 minut, inną sieć nie", async () => {
    const event = await seedProtected();
    for (let i = 0; i < network.max - 1; i++) {
      await unlock(event.token, "zle-haslo");
    }
    // Ostatnie dwa miejsca naraz: liczenie i zapis są jednym poleceniem.
    const last = await Promise.all(
      [1, 2, 3].map(() => unlock(event.token, "zle-haslo")),
    );
    expect(last.map((result) => result.status).sort()).toEqual([
      "rate_limited",
      "rate_limited",
      "wrong_password",
    ]);
    expect((await unlock(event.token)).status).toBe("rate_limited");
    expect(await attemptsFor(event.id)).toHaveLength(network.max);
    expect((await unlock(event.token, PASSWORD, "198.51.100.9")).status).toBe(
      "granted",
    );
    const later = NOW + network.windowMs;
    expect(
      (await unlock(event.token, PASSWORD, "203.0.113.1", later)).status,
    ).toBe("granted");
  }, 30_000);

  it("po 500 próbach w godzinę blokuje całe wydarzenie, inne nie", async () => {
    const [event, other] = [await seedProtected(), await seedProtected()];
    await fillAttempts(event.id, perEvent.max, (i) => `siec-${i}`);
    expect((await unlock(event.token)).status).toBe("rate_limited");
    expect((await unlock(other.token)).status).toBe("granted");
  });

  it("czyści wpisy starsze niż godzina", async () => {
    const event = await seedProtected();
    await fillAttempts(event.id, 3, () => "stara", NOW - 60 * MINUTE);
    await fillAttempts(event.id, 2, () => "swieza", NOW - 59 * MINUTE);
    await unlock(event.token);
    const left = await attemptsFor(event.id);
    expect(left.map((row) => row.networkHash)).toEqual(["swieza", "swieza"]);
  });
});
