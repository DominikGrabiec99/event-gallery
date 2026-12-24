import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupEventStep, countLeftovers } from "@/features/admin/cleanup";
import { media, wishes } from "@/lib/db/schema";
import { originalKey, thumbKey } from "@/lib/storage/keys";
import {
  createTestStorage,
  seedEvent,
  seedWish,
  type SeededEvent,
} from "../../helpers/db";
import { setupTestDb } from "../../helpers/setup-test-db";

const ctx = setupTestDb();
const { bucket, storage } = createTestStorage();
beforeEach(() => bucket.objects.clear());

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const OLD = NOW - 46 * DAY;
const RECENT = NOW - 44 * DAY;
const SIZE = 4;

/**
 * Rekord bez `thumbKey` (jak przed potwierdzeniem); `stored` i `thumb` to
 * obiekty, które dotarły do storage.
 */
async function seedUpload(
  event: SeededEvent,
  {
    stored = 0,
    thumb = false,
    ...overrides
  }: Partial<typeof media.$inferInsert> & {
    stored?: number;
    thumb?: boolean;
  } = {},
) {
  const id = crypto.randomUUID();
  const [record] = await ctx.db
    .insert(media)
    .values({
      id,
      eventId: event.id,
      kind: "photo",
      status: "uploading",
      originalKey: originalKey(event.id, id, "image/jpeg"),
      mime: "image/jpeg",
      sizeBytes: SIZE,
      guestId: "gosc",
      uploaderHash: "hash",
      createdAt: OLD,
      ...overrides,
    })
    .returning();
  if (stored) await bucket.put(record.originalKey, new ArrayBuffer(stored));
  if (thumb) {
    await bucket.put(thumbKey(event.id, id), new ArrayBuffer(1));
  }
  return record;
}

const seedDraft = (event: SeededEvent, createdAt = OLD) =>
  seedWish(ctx.db, event.id, {
    status: "draft",
    publishedAt: null,
    createdAt,
  });

const mediaById = async (id: string) =>
  (await ctx.db.select().from(media).where(eq(media.id, id)))[0];
const wishById = async (id: string) =>
  (await ctx.db.select().from(wishes).where(eq(wishes.id, id)))[0];

const run = (event: SeededEvent, options: { recover?: boolean } = {}) =>
  cleanupEventStep(ctx.db, storage, event, { now: NOW, ...options });

it("kasuje niedokończone po 45 dniach razem z miniaturą bez thumbKey", async () => {
  const event = await seedEvent(ctx.db);
  const partial = await seedUpload(event, { stored: SIZE - 1, thumb: true });
  const empty = await seedUpload(event, { thumb: true });
  const replaced = await seedUpload(event, { status: "failed", stored: SIZE });
  const fresh = await seedUpload(event, { createdAt: RECENT, thumb: true });
  const kept = [];
  for (const status of ["visible", "pending", "hidden"] as const) {
    kept.push(await seedUpload(event, { status, stored: SIZE }));
  }
  expect(await countLeftovers(ctx.db, event.id, NOW)).toEqual({
    files: 3,
    wishes: 0,
  });

  expect(await run(event)).toMatchObject({
    done: true,
    removed: 3,
    published: 0,
    wishesToApproval: 0,
    filesToApproval: 0,
  });

  for (const record of [partial, empty, replaced]) {
    expect(await mediaById(record.id)).toBeUndefined();
  }
  expect([...bucket.objects.keys()].sort()).toEqual(
    [thumbKey(event.id, fresh.id), ...kept.map((r) => r.originalKey)].sort(),
  );
  for (const record of [fresh, ...kept]) {
    expect(await mediaById(record.id)).toMatchObject({ status: record.status });
  }
});

it("plik, który dotarł w całości, trafia do akceptacji zamiast zniknąć", async () => {
  const event = await seedEvent(ctx.db);
  const arrived = await seedUpload(event, { stored: SIZE, thumb: true });

  expect(await run(event)).toMatchObject({
    removed: 0,
    filesToApproval: 1,
    done: true,
  });
  expect(await mediaById(arrived.id)).toMatchObject({
    status: "pending",
    publishedAt: OLD,
    thumbKey: thumbKey(event.id, arrived.id),
  });
  expect(bucket.objects.size).toBe(2);
});

describe("wpisy-szkice", () => {
  it("stary szkic bez załącznika czeka na organizatora, świeży zostaje", async () => {
    const event = await seedEvent(ctx.db);
    const old = await seedDraft(event);
    const fresh = await seedDraft(event, RECENT);
    const partial = await seedUpload(event, { wishId: old.id, stored: 1 });

    expect(await run(event)).toMatchObject({
      removed: 1,
      wishesToApproval: 1,
      done: true,
    });
    expect(await wishById(old.id)).toMatchObject({
      status: "pending",
      publishedAt: OLD,
      body: old.body,
    });
    expect((await wishById(fresh.id)).status).toBe("draft");
    expect(await mediaById(partial.id)).toBeUndefined();
  });

  it.each([
    ["visible", false, "visible"],
    ["visible", true, "pending"],
    // Niezatwierdzony załącznik nie pokazuje się po wyłączeniu akceptacji.
    ["pending", false, "pending"],
    ["hidden", false, "hidden"],
  ] as const)(
    "z załącznikiem %s (akceptacja: %s) → %s",
    async (attachment, requireApproval, expected) => {
      const event = await seedEvent(ctx.db, { requireApproval });
      // Bez limitu wieku: publikacja po prostu nie doszła.
      const wish = await seedDraft(event, NOW);
      await seedUpload(event, {
        wishId: wish.id,
        status: attachment,
        createdAt: NOW,
      });

      const step = await run(event);

      expect(step.done).toBe(true);
      expect((await wishById(wish.id)).status).toBe(expected);
      expect(step.published).toBe(expected === "visible" ? 1 : 0);
      expect(step.wishesToApproval).toBe(expected === "pending" ? 1 : 0);
    },
  );

  it("uratowany załącznik publikuje swój szkic do akceptacji", async () => {
    const event = await seedEvent(ctx.db);
    const wish = await seedDraft(event);
    const file = await seedUpload(event, { wishId: wish.id, stored: SIZE });

    expect(await run(event)).toMatchObject({
      wishesToApproval: 1,
      filesToApproval: 0,
      done: true,
    });
    expect((await wishById(wish.id)).status).toBe("pending");
    expect((await mediaById(file.id)).status).toBe("pending");
  });

  it("przy widocznym wpisie uratowany plik zostaje ukryty", async () => {
    const event = await seedEvent(ctx.db);
    const wish = await seedWish(ctx.db, event.id);
    const file = await seedUpload(event, { wishId: wish.id, stored: SIZE });
    await run(event);
    expect((await mediaById(file.id)).status).toBe("hidden");
    expect((await wishById(wish.id)).status).toBe("visible");
  });
});

it("duże sprzątanie idzie porcjami i nie rusza sąsiada ani rewizji", async () => {
  const event = await seedEvent(ctx.db);
  const neighbour = await seedEvent(ctx.db);
  const other = await seedUpload(neighbour, { stored: 1 });
  for (let i = 0; i < 21; i++) await seedUpload(event);

  expect(await run(event)).toMatchObject({ removed: 20, done: false });
  expect(await run(event)).toMatchObject({ removed: 1, done: true });
  expect(await mediaById(other.id)).toBeDefined();
  expect(bucket.objects.size).toBe(1);
});

it("błąd storage: rekordy zostają do ponowienia", async () => {
  const event = await seedEvent(ctx.db);
  const file = await seedUpload(event, { stored: 1 });
  const spies = [
    vi.spyOn(bucket, "delete").mockRejectedValueOnce(new Error("R2")),
    vi.spyOn(console, "error").mockImplementation(() => {}),
  ];
  await expect(run(event)).rejects.toThrow("cleanup");
  expect(await mediaById(file.id)).toBeDefined();
  spies.forEach((spy) => spy.mockRestore());
  expect(await run(event)).toMatchObject({ removed: 1, done: true });
});

describe("ratunek przed usunięciem", () => {
  it("ratuje świeże kompletne pliki i szkice, niczego nie kasując", async () => {
    const event = await seedEvent(ctx.db, { requireApproval: false });
    const fresh = await seedUpload(event, { stored: SIZE, createdAt: NOW });
    const running = await seedUpload(event, { stored: 1, createdAt: NOW });
    const oldPartial = await seedUpload(event, { stored: 1 });
    const replaced = await seedUpload(event, {
      status: "failed",
      stored: SIZE,
    });
    const written = await seedDraft(event, NOW - 2 * 60 * 60 * 1000);
    const writing = await seedDraft(event, NOW);
    const attached = await seedDraft(event, NOW);
    await seedUpload(event, {
      wishId: attached.id,
      stored: SIZE,
      createdAt: NOW,
    });

    expect(await run(event, { recover: true })).toMatchObject({
      removed: 0,
      filesToApproval: 1,
      wishesToApproval: 2,
      published: 0,
      done: true,
    });

    expect((await mediaById(fresh.id)).status).toBe("pending");
    for (const record of [running, oldPartial, replaced]) {
      expect((await mediaById(record.id)).status).toBe(record.status);
    }
    expect((await wishById(written.id)).status).toBe("pending");
    expect((await wishById(attached.id)).status).toBe("pending");
    expect((await wishById(writing.id)).status).toBe("draft");
  });

  it("idzie dalej mimo wysyłek, których nie da się uratować", async () => {
    const event = await seedEvent(ctx.db);
    for (let i = 0; i < 45; i++) {
      await seedUpload(event, { stored: i % 2 ? SIZE : 0, createdAt: NOW });
    }
    let after: string | undefined;
    let rescued = 0;
    let steps = 0;
    for (let done = false; !done; steps++) {
      const step = await cleanupEventStep(ctx.db, storage, event, {
        now: NOW,
        recover: true,
        after,
      });
      ({ done, after } = step);
      rescued += step.filesToApproval;
    }
    expect({ steps, rescued }).toEqual({ steps: 3, rescued: 22 });
  });
});
