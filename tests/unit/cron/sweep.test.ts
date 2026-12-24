/** Cron kasuje bez człowieka: każde „może” i „nigdy” na prawdziwej D1. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runSweep } from "@/features/cron/sweep";
import { purgeEventStep, startEventDeletion } from "@/features/events/delete";
import { completeUpload } from "@/features/upload/server";
import {
  deletedEvents,
  events,
  media,
  passwordAttempts,
  wishes,
} from "@/lib/db/schema";
import { eventPrefix, thumbKey } from "@/lib/storage/keys";
import {
  createTestStorage,
  seedEvent,
  seedWish,
  UPLOAD_SIZE,
  uploadSeeder,
} from "../../helpers/db";
import { setupTestDb } from "../../helpers/setup-test-db";

const ctx = setupTestDb();
const { bucket, storage } = createTestStorage();

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;
const OLD = NOW - 46 * DAY;
const SIZE = UPLOAD_SIZE;

const env = (mode?: string, overrides: object = {}) =>
  ({
    DB: ctx.d1,
    MEDIA: bucket,
    APP_ENV: "local",
    STORAGE_DRIVER: "local",
    CRON_MODE: mode,
    ...overrides,
  }) as unknown as CloudflareEnv;

const sweep = (mode: string | undefined = "delete") => runSweep(env(mode), NOW);

beforeEach(async () => {
  bucket.objects.clear();
  for (const table of [
    media,
    wishes,
    passwordAttempts,
    events,
    deletedEvents,
  ]) {
    await ctx.db.delete(table);
  }
});
afterEach(() => vi.restoreAllMocks());

const put = (key: string, size = 1) => bucket.put(key, new ArrayBuffer(size));
const keys = () => [...bucket.objects.keys()].sort();

const { upload, byId } = uploadSeeder(ctx, bucket, OLD);

const listDeleted = (eventId: string, deletedAt = NOW - 2 * DAY) =>
  ctx.db.insert(deletedEvents).values({ eventId, deletedAt });

const listed = async () =>
  (await ctx.db.select().from(deletedEvents)).map((row) => row.eventId);

/** Cała baza i bucket, do porównania „nic się nie zmieniło”. */
const snapshot = async () => ({
  events: await ctx.db.select().from(events),
  media: await ctx.db.select().from(media).orderBy(media.id),
  wishes: await ctx.db.select().from(wishes).orderBy(wishes.id),
  attempts: await ctx.db.select().from(passwordAttempts),
  deleted: await ctx.db.select().from(deletedEvents),
  objects: keys(),
});

const attempt = (eventId: string, createdAt: number) =>
  ctx.db.insert(passwordAttempts).values({
    id: crypto.randomUUID(),
    eventId,
    networkHash: "siec",
    createdAt,
  });

/** Wszystko, co cron może ruszyć, po jednym. */
async function seedWork() {
  const event = await seedEvent(ctx.db);
  const arrived = await upload(event, { stored: SIZE, thumb: true });
  const partial = await upload(event, { stored: SIZE - 1, thumb: true });
  const gone = crypto.randomUUID();
  await listDeleted(gone);
  await put(`${eventPrefix(gone)}originals/spozniony.jpg`);
  await attempt(event.id, NOW - HOUR - 1);
  return { event, arrived, partial, gone };
}

const WORK = { rescued: 1, removed: 1, objects: 1, attempts: 1, errors: 0 };
const NOTHING = { rescued: 0, removed: 0, objects: 0, attempts: 0, errors: 0 };

describe("może", () => {
  it("kompletną starą wysyłkę przenosi do akceptacji", async () => {
    const event = await seedEvent(ctx.db);
    const withThumb = await upload(event, { stored: SIZE, thumb: true });
    const without = await upload(event, { stored: SIZE });
    const wish = await seedWish(ctx.db, event.id);
    const attached = await upload(event, { stored: SIZE, wishId: wish.id });
    const before = keys();

    expect(await sweep()).toMatchObject({ rescued: 3, removed: 0 });

    expect(await byId(withThumb.id)).toMatchObject({
      status: "pending",
      publishedAt: OLD,
      thumbKey: thumbKey(event.id, withThumb.id),
    });
    expect(await byId(without.id)).toMatchObject({
      status: "pending",
      thumbKey: null,
    });
    // Przy widocznym wpisie „oczekujący” załącznik widzieliby goście.
    expect((await byId(attached.id)).status).toBe("hidden");
    expect(keys()).toEqual(before);
  });

  it("usuwa starą wysyłkę bez oryginału albo z uciętym, z miniaturą", async () => {
    const event = await seedEvent(ctx.db);
    const longer = await upload(event, { stored: SIZE + 1 });
    const partial = await upload(event, { stored: SIZE - 1, thumb: true });
    const empty = await upload(event, { thumb: true });

    expect(await sweep()).toMatchObject({ removed: 3, rescued: 0 });

    for (const record of [partial, empty, longer]) {
      expect(await byId(record.id)).toBeUndefined();
    }
    expect(keys()).toEqual([]);
  });

  it("usuwa spóźnione obiekty po usunięciu wydarzenia w panelu", async () => {
    const event = await seedEvent(ctx.db, { name: "Stare" });
    await startEventDeletion(ctx.db, { id: event.id, name: "Stare" });
    await purgeEventStep(ctx.db, storage, event.id, NOW - 2 * DAY);
    await put(`${eventPrefix(event.id)}originals/spozniony.jpg`);
    await put(`${eventPrefix(event.id)}thumbs/spozniony.jpg`);

    expect(await sweep()).toMatchObject({ objects: 2, errors: 0 });
    expect(keys()).toEqual([]);
    expect(await listed()).toEqual([event.id]);
  });

  it("zdejmuje id z listy po 7 dniach, ale tylko przy pustym prefiksie", async () => {
    const [old, young, withLate] = [1, 2, 3].map(() => crypto.randomUUID());
    await listDeleted(old, NOW - 8 * DAY);
    await listDeleted(young, NOW - 6 * DAY);
    await listDeleted(withLate, NOW - 8 * DAY);
    await put(`${eventPrefix(withLate)}originals/a.jpg`);

    await sweep();
    expect((await listed()).sort()).toEqual([young, withLate].sort());
    await sweep();
    expect(await listed()).toEqual([young]);
  });

  it("usuwa próby hasła starsze niż godzina", async () => {
    const event = await seedEvent(ctx.db);
    await attempt(event.id, NOW - HOUR - 1);
    await attempt(event.id, NOW - HOUR);
    await attempt(event.id, NOW - HOUR + 1);

    expect(await sweep()).toMatchObject({ attempts: 2 });
    expect(await ctx.db.select().from(passwordAttempts)).toHaveLength(1);
  });
});

describe("nigdy", () => {
  it("pusta baza i pełny bucket: zero usunięć", async () => {
    for (let i = 0; i < 3; i++) {
      const prefix = eventPrefix(crypto.randomUUID());
      await put(`${prefix}originals/a.jpg`);
      await put(`${prefix}thumbs/a.jpg`);
    }
    await put("kopia-zapasowa/a.jpg");
    const before = keys();

    expect(await sweep()).toEqual({ mode: "delete", ...NOTHING });
    expect(keys()).toEqual(before);
  });

  it("obca baza z własnymi porzuconymi wysyłkami nie rusza bucketu", async () => {
    const theirs = `${eventPrefix(crypto.randomUUID())}originals/cudzy.jpg`;
    await put(theirs, SIZE);
    const foreign = await seedEvent(ctx.db);
    await upload(foreign);

    expect(await sweep()).toMatchObject({ removed: 1, objects: 0 });
    expect(keys()).toEqual([theirs]);
  });

  it.each(["pending", "visible", "hidden", "failed"] as const)(
    "plik %s zostaje, nawet bardzo stary i bez obiektu",
    async (status) => {
      const event = await seedEvent(ctx.db);
      await upload(event, { status, createdAt: 1, stored: SIZE });
      await upload(event, { status, createdAt: 1, thumb: true });
      const before = await snapshot();

      expect(await sweep()).toMatchObject(NOTHING);
      expect(await snapshot()).toEqual(before);
    },
  );

  it("wysyłka do 45 dni zostaje", async () => {
    const event = await seedEvent(ctx.db);
    const createdAt = NOW - 45 * DAY;
    await upload(event, { createdAt, thumb: true });
    await upload(event, { createdAt, stored: SIZE });
    const before = await snapshot();

    expect(await sweep()).toMatchObject(NOTHING);
    expect(await snapshot()).toEqual(before);
  });

  it("wpisy i szkice zostają, także przy usuwanym załączniku", async () => {
    const event = await seedEvent(ctx.db);
    const draft = { status: "draft", publishedAt: null, createdAt: 1 } as const;
    const withPartial = await seedWish(ctx.db, event.id, draft);
    const withArrived = await seedWish(ctx.db, event.id, draft);
    await seedWish(ctx.db, event.id, draft);
    await seedWish(ctx.db, event.id, { createdAt: 1 });
    await upload(event, { wishId: withPartial.id });
    await upload(event, { wishId: withArrived.id, stored: SIZE });
    const before = (await snapshot()).wishes;

    expect(await sweep()).toMatchObject({ removed: 1, rescued: 1 });
    expect((await snapshot()).wishes).toEqual(before);
  });

  it("wydarzenie w trakcie usuwania zostaje nietknięte", async () => {
    const event = await seedEvent(ctx.db, { deletingAt: 1 });
    await upload(event, { stored: SIZE, thumb: true });
    await upload(event, { thumb: true });
    // Nawet gdyby jego id trafiło na listę, bo wydarzenie wciąż istnieje.
    await listDeleted(event.id, 1);
    const before = await snapshot();

    expect(await sweep()).toMatchObject(NOTHING);
    expect(await snapshot()).toEqual(before);
  });

  it("klucze spoza events/<id>/ zostają, także wskazane przez rekord", async () => {
    const event = await seedEvent(ctx.db);
    const neighbour = await seedEvent(ctx.db);
    const foreign = [
      "o/poza.jpg",
      "events/nie-uuid/originals/a.jpg",
      `${eventPrefix(neighbour.id)}originals/sasiad.jpg`,
    ];
    for (const key of foreign) await put(key, 1);
    for (const key of foreign) {
      await upload(event, { originalKey: key });
    }

    expect(await sweep()).toMatchObject({ removed: 3, errors: 0 });
    expect(keys()).toEqual([...foreign].sort());
  });

  it("obiekty: poza listą, na liście od niedawna i żywego wydarzenia", async () => {
    const event = await seedEvent(ctx.db);
    const young = crypto.randomUUID();
    await listDeleted(young, NOW - DAY);
    await listDeleted(event.id, 1);
    await put(`${eventPrefix(event.id)}originals/a.jpg`);
    await put(`${eventPrefix(young)}originals/a.jpg`);
    await put(`${eventPrefix(crypto.randomUUID())}originals/bez-rekordu.jpg`);
    const before = await snapshot();

    expect(await sweep()).toMatchObject(NOTHING);
    expect(await snapshot()).toEqual(before);
  });

  it("sąsiednie wydarzenie zostaje w całości", async () => {
    const neighbour = await seedEvent(ctx.db);
    await upload(neighbour, {
      status: "visible",
      stored: SIZE,
      thumb: true,
    });
    await upload(neighbour, { createdAt: NOW, thumb: true });
    await attempt(neighbour.id, NOW);
    const kept = keys();
    const rows = (await snapshot()).media;
    await seedWork();

    await sweep();

    expect(keys()).toEqual(expect.arrayContaining(kept));
    expect(
      (await snapshot()).media.filter((row) => row.eventId === neighbour.id),
    ).toEqual(rows);
  });
});

describe("wyścigi", () => {
  /** Wykonuje `meanwhile` po tym, jak cron uznał plik za niekompletny. */
  function afterFirstHead(meanwhile: () => Promise<void>) {
    const head = bucket.head.bind(bucket);
    vi.spyOn(bucket, "head").mockImplementationOnce(async (key) => {
      const result = await head(key);
      await meanwhile();
      return result;
    });
  }

  it("potwierdzenie gościa w trakcie przebiegu wygrywa", async () => {
    const event = await seedEvent(ctx.db);
    const record = await upload(event);
    afterFirstHead(async () => {
      await put(record.originalKey, SIZE);
      expect(
        await completeUpload(ctx.db, storage, event, record.id, "gosc"),
      ).toEqual({ status: "visible" });
    });

    expect(await sweep()).toMatchObject({ removed: 0, errors: 0 });
    expect((await byId(record.id)).status).toBe("visible");
    expect(keys()).toEqual([record.originalKey]);
  });

  it("start usuwania wydarzenia w trakcie przebiegu wygrywa", async () => {
    const event = await seedEvent(ctx.db, { name: "Test" });
    const record = await upload(event, { thumb: true });
    afterFirstHead(async () => {
      await startEventDeletion(ctx.db, { id: event.id, name: "Test" });
    });

    expect(await sweep()).toMatchObject({ removed: 0 });
    expect(await byId(record.id)).toBeDefined();
    expect(keys()).toEqual([thumbKey(event.id, record.id)]);
  });
});

describe("tryb raportu", () => {
  it.each([undefined, "report", "DELETE", "delet", ""])(
    "CRON_MODE=%j liczy i niczego nie zmienia",
    async (mode) => {
      await seedWork();
      const before = await snapshot();

      expect(await runSweep(env(mode), NOW)).toEqual({
        mode: "report",
        ...WORK,
      });
      expect(await snapshot()).toEqual(before);
    },
  );

  it("`delete` robi to, co zapowiadał raport", async () => {
    await seedWork();
    expect(await sweep("delete")).toEqual({ mode: "delete", ...WORK });
  });
});

describe("limity i błędy", () => {
  it("50 wysyłek na przebieg, od najstarszych", async () => {
    const event = await seedEvent(ctx.db);
    for (let i = 0; i < 52; i++) {
      await upload(event, { createdAt: OLD - i });
    }

    expect(await sweep()).toMatchObject({ removed: 50 });
    const left = await ctx.db.select().from(media);
    expect(left.map((row) => row.createdAt).sort()).toEqual([OLD - 1, OLD]);
    expect(await sweep()).toMatchObject({ removed: 2 });
  });

  it("20 usuniętych wydarzeń na przebieg", async () => {
    for (let i = 0; i < 22; i++) {
      const id = crypto.randomUUID();
      await listDeleted(id);
      await put(`${eventPrefix(id)}originals/a.jpg`);
    }
    expect(await sweep()).toMatchObject({ objects: 20 });
    expect(keys()).toHaveLength(2);
  });

  it("1000 obiektów na przebieg, łącznie dla wydarzeń", async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    await listDeleted(first, NOW - 3 * DAY);
    await listDeleted(second, NOW - 2 * DAY);
    for (let i = 0; i < 700; i++) {
      await put(`${eventPrefix(first)}originals/${i}`);
      await put(`${eventPrefix(second)}originals/${i}`);
    }
    expect(await sweep()).toMatchObject({ objects: 1000 });
    expect(keys()).toHaveLength(400);
    expect(await sweep()).toMatchObject({ objects: 400 });
    expect(keys()).toEqual([]);
  });

  it("błąd storage przy jednej pozycji nie zatrzymuje reszty", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const event = await seedEvent(ctx.db);
    const broken = await upload(event, { createdAt: OLD - 1 });
    const fine = await upload(event);
    vi.spyOn(bucket, "head").mockRejectedValueOnce(new Error("R2"));
    await listDeleted("nie-uuid", 1);
    const gone = crypto.randomUUID();
    await listDeleted(gone);
    await put(`${eventPrefix(gone)}originals/a.jpg`);
    await attempt(event.id, 1);

    expect(await sweep()).toMatchObject({
      removed: 1,
      objects: 1,
      attempts: 1,
      errors: 2,
    });
    // Przy błędzie odczytu rekord zostaje: plik mógł dotrzeć.
    expect(await byId(broken.id)).toBeDefined();
    expect(await byId(fine.id)).toBeUndefined();
    expect(keys()).toEqual([]);
  });

  it("błąd całego etapu nie pomija następnych", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const gone = crypto.randomUUID();
    await listDeleted(gone);
    await put(`${eventPrefix(gone)}originals/a.jpg`);
    const event = await seedEvent(ctx.db);
    await attempt(event.id, 1);
    vi.spyOn(bucket, "list").mockRejectedValue(new Error("R2"));

    expect(await sweep()).toMatchObject({ attempts: 1, errors: 1 });
    expect(await listed()).toEqual([gone]);
  });

  it.each([
    { APP_ENV: undefined },
    { APP_ENV: "produkcja" },
    { STORAGE_DRIVER: "R2" },
    { APP_ENV: "production" },
  ])("błędna konfiguracja %j: nic nie rusza", async (broken) => {
    await seedWork();
    const before = await snapshot();

    await expect(runSweep(env("delete", broken), NOW)).rejects.toThrow(
      /konfiguracja|APP_ENV/i,
    );
    expect(await snapshot()).toEqual(before);
  });
});
