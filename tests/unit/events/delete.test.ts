import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getDeletionCounts } from "@/features/admin/counts";
import { purgeEventStep, startEventDeletion } from "@/features/events/delete";
import {
  deletedEvents,
  events,
  media,
  passwordAttempts,
  wishes,
} from "@/lib/db/schema";
import { eventPrefix, originalKey, thumbKey } from "@/lib/storage/keys";
import {
  createTestStorage,
  seedEvent,
  seedMedia,
  seedWish,
  type SeededEvent,
} from "../../helpers/db";
import { setupTestDb } from "../../helpers/setup-test-db";

const ctx = setupTestDb();
const { bucket, storage } = createTestStorage();

const object = () => new ArrayBuffer(1);

async function seedFile(
  event: SeededEvent,
  overrides: Parameters<typeof seedMedia>[3] = {},
) {
  const id = crypto.randomUUID();
  return seedMedia(ctx.db, bucket, event.id, {
    id,
    originalKey: originalKey(event.id, id, "image/jpeg"),
    thumbKey: thumbKey(event.id, id),
    ...overrides,
  });
}

/** Wydarzenie z plikami, wpisem, próbą hasła i obiektami bez rekordów. */
async function seedFull(orphans = 3) {
  const event = await seedEvent(ctx.db, { name: "Wesele Ani i Kuby" });
  await seedFile(event);
  await seedFile(event, { status: "uploading", thumbKey: null });
  const wish = await seedWish(ctx.db, event.id);
  await seedFile(event, { wishId: wish.id });
  await seedWish(ctx.db, event.id, { status: "draft" });
  await ctx.db.insert(passwordAttempts).values({
    id: crypto.randomUUID(),
    eventId: event.id,
    networkHash: "siec",
  });
  for (let i = 0; i < orphans; i++) {
    await bucket.put(
      `${eventPrefix(event.id)}originals/osierocony-${i}`,
      object(),
    );
  }
  return event;
}

const keysOf = (event: SeededEvent) =>
  [...bucket.objects.keys()].filter((key) =>
    key.startsWith(eventPrefix(event.id)),
  );

async function rowsOf(event: SeededEvent) {
  const count = async (
    table: typeof media | typeof wishes | typeof passwordAttempts,
  ) =>
    (await ctx.db.select().from(table).where(eq(table.eventId, event.id)))
      .length;
  return {
    events: (await ctx.db.select().from(events).where(eq(events.id, event.id)))
      .length,
    media: await count(media),
    wishes: await count(wishes),
    attempts: await count(passwordAttempts),
  };
}

const NOTHING = { events: 0, media: 0, wishes: 0, attempts: 0 };

const start = (event: SeededEvent, name = event.name) =>
  startEventDeletion(ctx.db, { id: event.id, name }, 1_000);

const step = (event: SeededEvent) => purgeEventStep(ctx.db, storage, event.id);

async function finish(event: SeededEvent) {
  let steps = 0;
  while (!(await step(event))!.done) {
    if (++steps > 100) throw new Error("usuwanie się nie kończy");
  }
}

const deletingAt = async (event: SeededEvent) =>
  (
    await ctx.db
      .select({ at: events.deletingAt })
      .from(events)
      .where(eq(events.id, event.id))
  )[0].at;

describe("start usuwania", () => {
  it("zła nazwa niczego nie rusza, a kroki bez startu nie działają", async () => {
    const event = await seedFull();
    const before = [await rowsOf(event), keysOf(event)];

    expect(await start(event, "Wesele Ani")).toBe(false);
    expect(await deletingAt(event)).toBeNull();
    expect(await step(event)).toBeNull();
    expect([await rowsOf(event), keysOf(event)]).toEqual(before);
  });

  it("nazwa bez wielkości liter; ponowny start nie zmienia chwili", async () => {
    const event = await seedFull();
    expect(await start(event, "  wesele ani I KUBY ")).toBe(true);
    await startEventDeletion(ctx.db, { id: event.id, name: event.name }, 2_000);
    expect(await deletingAt(event)).toBe(1_000);
  });

  it("nieznane wydarzenie", async () => {
    expect(
      await startEventDeletion(ctx.db, { id: crypto.randomUUID(), name: "x" }),
    ).toBe(false);
  });
});

describe("usuwanie porcjami", () => {
  it("kasuje wszystko swoje, także osierocone, i nie rusza sąsiada", async () => {
    const neighbour = await seedFull();
    const event = await seedFull();
    const before = [await rowsOf(neighbour), keysOf(neighbour)];
    await start(event);

    await finish(event);

    expect(await rowsOf(event)).toEqual(NOTHING);
    expect(keysOf(event)).toEqual([]);
    expect([await rowsOf(neighbour), keysOf(neighbour)]).toEqual(before);
    // Powtórzony ostatni krok.
    expect(await step(event)).toEqual({ done: true, removed: 0 });
  });

  it("ponad 1000 obiektów: porcje, a rekordy dopiero po storage", async () => {
    const event = await seedFull(1_200);
    await start(event);

    expect(await step(event)).toEqual({ done: false, removed: 1_000 });
    expect((await rowsOf(event)).media).toBe(3);
    await finish(event);
    expect(keysOf(event)).toEqual([]);
    expect(await rowsOf(event)).toEqual(NOTHING);
  });

  it("ponad 500 rekordów: kilka kroków", async () => {
    const event = await seedEvent(ctx.db);
    for (let i = 0; i < 600; i += 5) {
      await ctx.db.insert(wishes).values(
        Array.from({ length: 5 }, () => ({
          id: crypto.randomUUID(),
          eventId: event.id,
          guestId: "g",
          guestName: "Ania",
          body: "Sto lat",
        })),
      );
    }
    await start(event);
    expect(await step(event)).toEqual({ done: false, removed: 500 });
    expect(await step(event)).toEqual({ done: false, removed: 100 });
    expect(await step(event)).toEqual({ done: true, removed: 0 });
  });

  it("błąd storage w połowie: nic nie ginie z bazy, można dokończyć", async () => {
    const event = await seedFull(1_200);
    await start(event);
    await step(event);
    const broken = vi
      .spyOn(bucket, "delete")
      .mockRejectedValueOnce(new Error("R2"));

    await expect(step(event)).rejects.toThrow("R2");
    expect(await rowsOf(event)).toMatchObject({ events: 1, media: 3 });
    broken.mockRestore();

    await finish(event);
    expect(await rowsOf(event)).toEqual(NOTHING);
    expect(keysOf(event)).toEqual([]);
  });

  it("plik, który doszedł w trakcie, znika przed wydarzeniem", async () => {
    const event = await seedFull();
    await start(event);
    await step(event); // storage
    await step(event); // media
    await bucket.put(`${eventPrefix(event.id)}originals/spozniony`, object());

    await finish(event);
    expect(keysOf(event)).toEqual([]);
  });

  it("zapisuje id usuniętego razem z usunięciem, także po błędzie", async () => {
    const listed = async (event: SeededEvent) =>
      ctx.db
        .select()
        .from(deletedEvents)
        .where(eq(deletedEvents.eventId, event.id));
    const event = await seedEvent(ctx.db);
    await start(event);
    const broken = vi
      .spyOn(ctx.db, "batch")
      .mockRejectedValueOnce(new Error("D1"));
    await expect(step(event)).rejects.toThrow("D1");
    broken.mockRestore();
    expect(await listed(event)).toEqual([]);
    expect((await rowsOf(event)).events).toBe(1);

    expect(await purgeEventStep(ctx.db, storage, event.id, 5_000)).toEqual({
      done: true,
      removed: 0,
    });
    await step(event);
    expect(await listed(event)).toEqual([
      { eventId: event.id, deletedAt: 5_000 },
    ]);
  });

  it("dwa równoległe przebiegi kończą się bez błędu", async () => {
    const neighbour = await seedFull();
    const event = await seedFull(1_100);
    await start(event);

    await Promise.all([finish(event), finish(event)]);

    expect(await rowsOf(event)).toEqual(NOTHING);
    expect(keysOf(event)).toEqual([]);
    expect(keysOf(neighbour).length).toBeGreaterThan(0);
  });
});

it("liczy osobno to, co obejmuje eksport, i resztę w każdym wieku", async () => {
  const event = await seedFull();
  expect(await getDeletionCounts(ctx.db, event.id)).toEqual({
    files: 2,
    wishes: 1,
    outside: { files: 1, drafts: 1 },
  });

  // Przyjęty załącznik pod szkicem i świeży plik w trakcie wysyłki.
  const draft = await seedWish(ctx.db, event.id, { status: "draft" });
  await seedFile(event, { wishId: draft.id });
  await seedFile(event, { status: "uploading", thumbKey: null });
  await seedFile(event, { status: "failed", thumbKey: null });
  expect(await getDeletionCounts(ctx.db, event.id)).toEqual({
    files: 2,
    wishes: 1,
    outside: { files: 4, drafts: 2 },
  });
});
