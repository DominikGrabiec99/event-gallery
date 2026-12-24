import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { completeUpload, createUpload } from "@/features/upload/server";
import { createWish, publishWithoutAttachment } from "@/features/wishes/server";
import { media, wishes } from "@/lib/db/schema";
import type { CreateUploadInput } from "@/lib/validation/media";
import type { CreateWishInput } from "@/lib/validation/wishes";
import {
  createTestStorage,
  seedEvent,
  type SeededEvent as Event,
} from "../../helpers/db";
import { setupTestDb } from "../../helpers/setup-test-db";

const ctx = setupTestDb();
const { bucket, storage } = createTestStorage();

const uploadInput = (
  overrides: Partial<CreateUploadInput> = {},
): CreateUploadInput => ({
  mime: "image/jpeg",
  sizeBytes: 4,
  guestId: crypto.randomUUID(),
  clientUploadId: crypto.randomUUID(),
  ...overrides,
});

const register = (event: Event, input: CreateUploadInput) =>
  createUpload(ctx.db, storage, event, input, "hash");

/** Rejestracja, która musi się udać i dać adresy wysyłki. */
async function targets(event: Event, input: CreateUploadInput) {
  const result = await register(event, input);
  if (result instanceof Response || result.done)
    throw new Error("brak adresów");
  return result;
}

const records = (event: Event) =>
  ctx.db.select().from(media).where(eq(media.eventId, event.id));

/** Obiekt w storage o zadeklarowanym rozmiarze (zamiast prawdziwego PUT). */
async function put(event: Event, mediaId: string, size = 4) {
  const [record] = (await records(event)).filter((row) => row.id === mediaId);
  await bucket.put(record.originalKey, new ArrayBuffer(size));
}

const complete = (event: Event, mediaId: string, guestId: string) =>
  completeUpload(ctx.db, storage, event, mediaId, guestId);

const wishInput = (
  overrides: Partial<CreateWishInput> = {},
): CreateWishInput => ({
  guestId: crypto.randomUUID(),
  guestName: "Ania",
  body: "Sto lat",
  withAttachment: true,
  wishId: crypto.randomUUID(),
  ...overrides,
});

describe("ponowiona rejestracja (clientUploadId)", () => {
  it("niedokończony plik: ten sam rekord, bez limitu godzinowego", async () => {
    const event = await seedEvent(ctx.db);
    event.limits.uploadsPerGuestHour = 1;
    const input = uploadInput();
    const first = await targets(event, input);
    const second = await targets(event, input);
    expect(second.mediaId).toBe(first.mediaId);
    expect(second.original).toEqual(first.original);
    expect(await records(event)).toHaveLength(1);
    // Nowy plik nadal podlega limitowi.
    const other = await register(
      event,
      uploadInput({ guestId: input.guestId }),
    );
    expect((other as Response).status).toBe(429);
  });

  it("dwie równoległe rejestracje dają jeden rekord", async () => {
    const event = await seedEvent(ctx.db);
    const input = uploadInput();
    const [a, b] = await Promise.all([
      targets(event, input),
      targets(event, input),
    ]);
    expect(a.mediaId).toBe(b.mediaId);
    expect(await records(event)).toHaveLength(1);
  });

  it("ten sam identyfikator u innego gościa albo bez niego to osobne pliki", async () => {
    const event = await seedEvent(ctx.db);
    const input = uploadInput();
    await targets(event, input);
    await targets(event, { ...input, guestId: crypto.randomUUID() });
    await targets(event, { ...input, clientUploadId: undefined });
    await targets(event, { ...input, clientUploadId: undefined });
    expect(await records(event)).toHaveLength(4);
  });

  it("inny rozmiar albo typ: 400", async () => {
    const event = await seedEvent(ctx.db);
    const input = uploadInput();
    await targets(event, input);
    for (const change of [{ sizeBytes: 5 }, { mime: "image/png" as const }]) {
      const refused = await register(event, { ...input, ...change });
      expect((refused as Response).status).toBe(400);
    }
  });

  it.each(["visible", "pending", "hidden"] as const)(
    "plik w stanie %s: done, bez adresu do wysyłki, także po obniżeniu limitu",
    async (status) => {
      const event = await seedEvent(ctx.db);
      const input = uploadInput();
      const { mediaId } = await targets(event, input);
      await ctx.db.update(media).set({ status }).where(eq(media.id, mediaId));
      event.limits.photoMb = 0;
      expect(await register(event, input)).toEqual({ mediaId, done: true });
    },
  );
});

describe("załącznik wpisu", () => {
  async function draft(event: Event) {
    const input = wishInput();
    await createWish(ctx.db, event, input);
    return input;
  }

  it("zastąpiony załącznik nie da się potwierdzić, a ponowiony wraca", async () => {
    const event = await seedEvent(ctx.db);
    const wish = await draft(event);
    const { guestId, wishId } = wish;
    const first = uploadInput({ guestId, wishId });
    const old = await targets(event, first);
    const newer = await targets(event, uploadInput({ guestId, wishId }));
    await put(event, old.mediaId);

    const refused = (await complete(event, old.mediaId, guestId)) as Response;
    expect(refused.status).toBe(409);

    expect((await targets(event, first)).mediaId).toBe(old.mediaId);
    const statuses = new Map(
      (await records(event)).map((row) => [row.id, row.status]),
    );
    expect(statuses.get(old.mediaId)).toBe("uploading");
    expect(statuses.get(newer.mediaId)).toBe("failed");
    expect(await complete(event, old.mediaId, guestId)).toEqual({
      status: "visible",
    });
  });

  it("zastąpiony załącznik nie wraca, gdy wpis ma już inny", async () => {
    const event = await seedEvent(ctx.db);
    const { guestId, wishId } = await draft(event);
    const first = uploadInput({ guestId, wishId });
    await targets(event, first);
    const newer = await targets(event, uploadInput({ guestId, wishId }));
    await put(event, newer.mediaId);
    await complete(event, newer.mediaId, guestId);
    expect(((await register(event, first)) as Response).status).toBe(404);
  });

  it("done publikuje wpis, którego publikacja nie doszła", async () => {
    const event = await seedEvent(ctx.db);
    const { guestId, wishId } = await draft(event);
    const input = uploadInput({ guestId, wishId });
    const { mediaId } = await targets(event, input);
    await ctx.db
      .update(media)
      .set({ status: "visible" })
      .where(eq(media.id, mediaId));
    await register(event, input);
    const [wish] = await ctx.db
      .select()
      .from(wishes)
      .where(eq(wishes.id, wishId!));
    expect(wish.status).toBe("visible");
  });

  it("potwierdzenie uratowanego (oczekującego) pliku nie pokazuje go we wpisie", async () => {
    const event = await seedEvent(ctx.db, { requireApproval: false });
    const { guestId, wishId } = await draft(event);
    const { mediaId } = await targets(event, uploadInput({ guestId, wishId }));
    await ctx.db
      .update(media)
      .set({ status: "pending" })
      .where(eq(media.id, mediaId));
    await complete(event, mediaId, guestId);
    const [wish] = await ctx.db
      .select()
      .from(wishes)
      .where(eq(wishes.id, wishId!));
    expect(wish.status).toBe("pending");
  });
});

describe("wpis z identyfikatorem z przeglądarki", () => {
  const wishesOf = (event: Event) =>
    ctx.db.select().from(wishes).where(eq(wishes.eventId, event.id));

  it("ta sama treść: ten sam wpis, przed limitami", async () => {
    const event = await seedEvent(ctx.db);
    event.limits.wishesPerGuestHour = 1;
    const input = wishInput();
    const first = await createWish(ctx.db, event, input);
    event.limits.wishMaxChars = 2;
    expect(await createWish(ctx.db, event, input)).toEqual(first);
    expect(await wishesOf(event)).toHaveLength(1);
  });

  it("dwa równoległe wysłania dają jeden wpis", async () => {
    const event = await seedEvent(ctx.db);
    const input = wishInput();
    const [a, b] = await Promise.all([
      createWish(ctx.db, event, input),
      createWish(ctx.db, event, input),
    ]);
    expect(a).toEqual(b);
    expect(await wishesOf(event)).toHaveLength(1);
  });

  it("inna treść lub podpis poprawia wpis, po 15 minutach już nie", async () => {
    const event = await seedEvent(ctx.db);
    const input = wishInput();
    await createWish(ctx.db, event, input);
    await createWish(ctx.db, event, {
      ...input,
      body: "Nowa",
      guestName: "Ola",
    });
    expect(await wishesOf(event)).toMatchObject([
      { body: "Nowa", guestName: "Ola", status: "draft" },
    ]);
    const late = await createWish(
      ctx.db,
      event,
      { ...input, body: "Za późno" },
      Date.now() + 16 * 60_000,
    );
    expect((late as Response).status).toBe(403);
  });

  it("cudzy identyfikator: 404, także z innego wydarzenia", async () => {
    const event = await seedEvent(ctx.db);
    const other = await seedEvent(ctx.db);
    const input = wishInput();
    await createWish(ctx.db, event, input);
    for (const [target, attempt] of [
      [event, { ...input, guestId: crypto.randomUUID() }],
      [other, input],
    ] as const) {
      const refused = await createWish(ctx.db, target, attempt);
      expect((refused as Response).status).toBe(404);
    }
  });

  it("opublikowany bez załącznika wraca ze swoim stanem", async () => {
    const event = await seedEvent(ctx.db);
    const input = wishInput();
    await createWish(ctx.db, event, input);
    await publishWithoutAttachment(
      ctx.db,
      storage,
      event,
      input.wishId!,
      input.guestId,
    );
    expect(await createWish(ctx.db, event, input)).toEqual({
      wishId: input.wishId,
      status: "visible",
    });
  });
});
