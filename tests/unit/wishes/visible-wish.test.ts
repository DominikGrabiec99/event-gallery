import { afterAll, describe, expect, it } from "vitest";
import { getVisibleWish } from "@/features/wishes/server";
import {
  createTestDb,
  createTestStorage,
  seedEvent,
  seedMedia,
  seedWish,
} from "../../helpers/db";

const ctx = await createTestDb();
const { bucket, storage } = createTestStorage();
afterAll(() => ctx.dispose());

const find = (event: Awaited<ReturnType<typeof seedEvent>>, wishId: string) =>
  getVisibleWish(ctx.db, storage, event, wishId);

describe("getVisibleWish", () => {
  it("oddaje widoczny wpis z załącznikiem", async () => {
    const event = await seedEvent(ctx.db);
    const wish = await seedWish(ctx.db, event.id, { body: "Sto lat" });
    const file = await seedMedia(ctx.db, bucket, event.id, {
      wishId: wish.id,
      kind: "video",
    });

    expect(await find(event, wish.id)).toMatchObject({
      id: wish.id,
      body: "Sto lat",
      mine: false,
      editableUntil: null,
      attachment: { id: file.id, kind: "video" },
    });
  });

  it.each(["draft", "pending", "hidden"] as const)(
    "nie pokazuje wpisu o statusie %s",
    async (status) => {
      const event = await seedEvent(ctx.db);
      const wish = await seedWish(ctx.db, event.id, { status });
      expect(await find(event, wish.id)).toBeNull();
    },
  );

  it("nie pokazuje wpisu cudzego wydarzenia, nieistniejącego ani złego id", async () => {
    const event = await seedEvent(ctx.db);
    const other = await seedEvent(ctx.db);
    const wish = await seedWish(ctx.db, other.id);
    expect(await find(event, wish.id)).toBeNull();
    expect(await find(event, crypto.randomUUID())).toBeNull();
    expect(await find(event, "nie-uuid")).toBeNull();
  });

  it("nie pokazuje niczego przy wyłączonej księdze", async () => {
    const event = await seedEvent(ctx.db, { guestbookEnabled: false });
    const wish = await seedWish(ctx.db, event.id);
    expect(await find(event, wish.id)).toBeNull();
  });
});
