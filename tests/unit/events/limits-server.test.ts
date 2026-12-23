/** Każdy limit z ustawień wydarzenia egzekwowany po stronie serwera. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listDownloadFiles } from "@/features/download/server";
import { getEventById } from "@/features/events/queries";
import { completeUpload, createUpload } from "@/features/upload/server";
import { createWish, updateWish } from "@/features/wishes/server";
import { events, media, wishes, type EventRecord } from "@/lib/db/schema";
import { parseEventLimits, type EventLimits } from "@/lib/validation/limits";
import {
  createTestDb,
  createTestStorage,
  seedEvent,
  seedMedia,
  seedWish,
} from "../../helpers/db";

const MB = 1024 * 1024;
const NOW = Date.now();

let ctx: Awaited<ReturnType<typeof createTestDb>>;
const { bucket, storage } = createTestStorage();

beforeAll(async () => {
  ctx = await createTestDb();
});
afterAll(() => ctx.dispose());

const seed = (limits: Partial<EventLimits>, maxVideoSeconds = 60) =>
  seedEvent(ctx.db, { limits: JSON.stringify(limits), maxVideoSeconds });

const upload = (
  event: EventRecord,
  {
    guestId = crypto.randomUUID() as string,
    network = `siec-${event.id}`,
    ...file
  }: {
    guestId?: string;
    network?: string;
    mime?: "image/jpeg" | "video/mp4";
    sizeBytes?: number;
    durationS?: number;
  } = {},
) =>
  createUpload(
    ctx.db,
    storage,
    event,
    { mime: "image/jpeg", sizeBytes: 1000, guestId, ...file },
    network,
    NOW,
  );

const write = (
  event: EventRecord,
  body = "Sto lat!",
  guestId = crypto.randomUUID() as string,
) =>
  createWish(
    ctx.db,
    event,
    { guestId, guestName: "Ania", body, withAttachment: false },
    NOW,
  );

async function errorOf(result: unknown) {
  expect(result).toBeInstanceOf(Response);
  const response = result as Response;
  const { error } = (await response.json()) as {
    error: { code: string; message: string; field?: string };
  };
  return { status: response.status, ...error };
}

describe("odczyt limitów wydarzenia", () => {
  it("bez zapisu i przy zepsutym JSON daje domyślne", async () => {
    for (const limits of [null, "{zepsuty"]) {
      const event = await seedEvent(ctx.db, { limits });
      expect(event.limits).toEqual(parseEventLimits(null));
      expect((await getEventById(ctx.db, event.id))?.limits).toEqual(
        parseEventLimits(null),
      );
    }
  });
});

describe("limity pliku", () => {
  it("rozmiar zdjęcia i filmu oraz długość z wydarzenia", async () => {
    const event = await seed({ photoMb: 2, videoMb: 20 }, 10);

    expect(
      await errorOf(await upload(event, { sizeBytes: 2 * MB + 1 })),
    ).toEqual({
      status: 400,
      code: "FILE_TOO_LARGE",
      message: "Plik jest za duży (maks. 2 MB).",
    });
    expect(
      await errorOf(
        await upload(event, { mime: "video/mp4", sizeBytes: 20 * MB + 1 }),
      ),
    ).toMatchObject({ message: "Plik jest za duży (maks. 20 MB)." });
    expect(
      await errorOf(await upload(event, { mime: "video/mp4", durationS: 11 })),
    ).toMatchObject({ code: "VIDEO_TOO_LONG" });
    expect(await upload(event, { sizeBytes: 2 * MB })).not.toBeInstanceOf(
      Response,
    );
  });

  it("podniesiony limit przepuszcza plik ponad domyślny", async () => {
    const event = await seed({ videoMb: 500 });
    expect(
      await upload(event, { mime: "video/mp4", sizeBytes: 500 * MB }),
    ).not.toBeInstanceOf(Response);
  });

  it("plik zarejestrowany przed obniżeniem kończy się normalnie", async () => {
    const event = await seed({});
    const guestId = crypto.randomUUID();
    const registered = await upload(event, { guestId, sizeBytes: 3 * MB });
    if (registered instanceof Response) throw new Error("odmowa");
    const { mediaId } = registered;
    const [record] = await ctx.db
      .select()
      .from(media)
      .where(eq(media.id, mediaId));
    await bucket.put(record.originalKey, new ArrayBuffer(3 * MB));

    await ctx.db
      .update(events)
      .set({ limits: '{"photoMb":1}' })
      .where(eq(events.id, event.id));
    const lowered = (await getEventById(ctx.db, event.id))!;

    expect(
      await completeUpload(ctx.db, storage, lowered, mediaId, guestId),
    ).toEqual({ status: "visible" });
  });
});

describe("limity godzinowe plików", () => {
  const limits = { uploadsPerGuestHour: 10, uploadsPerNetworkHour: 100 };

  async function fill(
    eventId: string,
    count: number,
    overrides: { guestId?: string; uploaderHash?: string },
  ) {
    for (let i = 0; i < count; i++) {
      await seedMedia(ctx.db, bucket, eventId, {
        createdAt: NOW - 1000,
        ...overrides,
      });
    }
  }

  it("na gościa: tylko jego pliki z tego wydarzenia", async () => {
    const [event, other] = [await seed(limits), await seed(limits)];
    const guestId = crypto.randomUUID();
    await fill(other.id, 10, { guestId });
    await fill(event.id, 9, { guestId });
    expect(await upload(event, { guestId })).not.toBeInstanceOf(Response);
    // Dziesiąty plik (właśnie zarejestrowany) wyczerpuje limit.
    expect(await errorOf(await upload(event, { guestId }))).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });

  it("na sieć: wspólny dla gości", async () => {
    const event = await seed(limits);
    await fill(event.id, 100, { uploaderHash: `siec-${event.id}` });
    expect(await errorOf(await upload(event))).toMatchObject({ status: 429 });
    expect(await upload(event, { network: "inna" })).not.toBeInstanceOf(
      Response,
    );
  });
});

describe("limity księgi gości", () => {
  it("wpisy na godzinę liczone w obrębie wydarzenia", async () => {
    const limits = { wishesPerGuestHour: 2 };
    const [event, other] = [await seed(limits), await seed(limits)];
    const guestId = crypto.randomUUID();
    for (const target of [other, other, event, event]) {
      expect(await write(target, "Hej", guestId)).not.toBeInstanceOf(Response);
    }
    expect(await errorOf(await write(event, "Hej", guestId))).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });

  it("długość wpisu z wydarzenia", async () => {
    const event = await seed({ wishMaxChars: 100 });
    expect(await write(event, "x".repeat(100))).not.toBeInstanceOf(Response);
    expect(await errorOf(await write(event, "x".repeat(101)))).toEqual({
      status: 400,
      code: "WISH_TOO_LONG",
      field: "body",
      message: "Wpis może mieć maksymalnie 100 znaków (teraz: 101).",
    });
  });

  it("starszy dłuższy wpis można poprawić, ale nie wydłużyć", async () => {
    const event = await seed({ wishMaxChars: 100 });
    const guestId = crypto.randomUUID();
    const wish = await seedWish(ctx.db, event.id, {
      guestId,
      body: "x".repeat(300),
      createdAt: NOW,
    });
    const edit = (body: string) =>
      updateWish(ctx.db, event, wish.id, { guestId, body }, NOW);

    expect(await errorOf(await edit("y".repeat(301)))).toMatchObject({
      code: "WISH_TOO_LONG",
      message: "Wpis może mieć maksymalnie 300 znaków (teraz: 301).",
    });
    expect((await edit("y".repeat(300))).status).toBe(200);
    const [saved] = await ctx.db
      .select()
      .from(wishes)
      .where(eq(wishes.id, wish.id));
    expect(saved.body).toBe("y".repeat(300));
  });
});

describe("limity pobierania", () => {
  it("odpowiedź niesie aktualne limity paczek", async () => {
    const event = await seed({ sharePackFiles: 3, zipPackMb: 100 });
    const file = await seedMedia(ctx.db, bucket, event.id);
    const result = await listDownloadFiles(ctx.db, storage, event, {
      mediaIds: [file.id],
      guestId: undefined,
    });
    expect(result.limits).toEqual({
      sharePackFiles: 3,
      sharePackMb: 300,
      zipPackMb: 100,
    });
  });
});
