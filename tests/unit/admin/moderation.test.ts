import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getEventCounts } from "@/features/admin/counts";
import { moderateMedia, moderateWish } from "@/features/admin/moderation";
import {
  listModerationMedia,
  listModerationWishes,
} from "@/features/admin/moderation-list";
import { getEventUsage, THUMB_BYTES_ESTIMATE } from "@/features/admin/stats";
import { listDownloadFiles } from "@/features/download/server";
import { deleteOwnMedia, listGallery } from "@/features/gallery/server";
import { completeUpload } from "@/features/upload/server";
import { updateEventSettings } from "@/features/events/queries";
import { parseEventLimits } from "@/lib/validation/limits";
import {
  deleteWish,
  listWishes,
  publishWithoutAttachment,
  updateWish,
} from "@/features/wishes/server";
import type { Db } from "@/lib/db/client";
import { events, media, wishes } from "@/lib/db/schema";
import type { ModerationAction } from "@/lib/validation/moderation";
import {
  createTestDb,
  createTestStorage,
  seedEvent,
  seedMedia,
  seedWish,
} from "../../helpers/db";

const NOW = 5_000_000;
let db: Db;
let dispose: () => Promise<void>;
const { bucket, storage } = createTestStorage();

beforeAll(async () => {
  ({ db, dispose } = await createTestDb());
}, 60_000);
afterAll(() => dispose());

const mediaById = async (id: string) =>
  (await db.select().from(media).where(eq(media.id, id)))[0];
const wishById = async (id: string) =>
  (await db.select().from(wishes).where(eq(wishes.id, id)))[0];
const revision = async (id: string) =>
  (await db.select().from(events).where(eq(events.id, id)))[0].contentRevision;

describe("moderateMedia", () => {
  it.each<[ModerationAction, string, string, number]>([
    ["approve", "pending", "visible", 0],
    ["hide", "pending", "hidden", 1],
    ["hide", "visible", "hidden", 1],
    ["show", "hidden", "visible", 1],
  ])("%s: %s → %s", async (action, from, to, bumps) => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id, {
      status: from as "pending",
    });

    const result = await moderateMedia(
      db,
      storage,
      { eventId: event.id, mediaIds: [file.id], action },
      NOW,
    );

    expect(result).toEqual({ ok: true });
    expect(await mediaById(file.id)).toMatchObject({
      status: to,
      // Tylko akceptacja przesuwa plik na górę listy.
      publishedAt: action === "approve" ? NOW : 1_000,
    });
    expect(await revision(event.id)).toBe(bumps);
  });

  it("przywrócony plik bez daty publikacji dostaje ją teraz", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id, {
      status: "hidden",
      publishedAt: null,
    });
    await moderateMedia(
      db,
      storage,
      { eventId: event.id, mediaIds: [file.id], action: "show" },
      NOW,
    );
    expect((await mediaById(file.id)).publishedAt).toBe(NOW);
  });

  it.each<ModerationAction>(["approve", "hide", "show", "delete"])(
    "%s nie rusza cudzego wydarzenia, załącznika ani niewysłanego pliku",
    async (action) => {
      const event = await seedEvent(db);
      const other = await seedEvent(db);
      const status =
        action === "approve"
          ? "pending"
          : action === "show"
            ? "hidden"
            : "visible";
      const wish = await seedWish(db, event.id);
      const untouched = [
        await seedMedia(db, bucket, other.id, { status }),
        await seedMedia(db, bucket, event.id, { status, wishId: wish.id }),
        await seedMedia(db, bucket, event.id, { status: "uploading" }),
        await seedMedia(db, bucket, event.id, { status: "failed" }),
      ];

      await moderateMedia(db, storage, {
        eventId: event.id,
        mediaIds: untouched.map((file) => file.id),
        action,
      });

      for (const file of untouched) {
        expect(await mediaById(file.id)).toEqual(file);
        expect(bucket.objects.has(file.originalKey)).toBe(true);
      }
    },
  );

  it("usuwa ponad 80 plików razem z obiektami", async () => {
    const event = await seedEvent(db);
    const files = [];
    for (let index = 0; index < 90; index++) {
      files.push(await seedMedia(db, bucket, event.id));
    }

    const ids = files.map((file) => file.id);
    await moderateMedia(db, storage, {
      eventId: event.id,
      mediaIds: ids,
      action: "hide",
    });
    expect((await getEventCounts(db, event.id)).files.hidden).toBe(90);

    await moderateMedia(db, storage, {
      eventId: event.id,
      mediaIds: ids,
      action: "delete",
    });
    expect(
      await db.select().from(media).where(eq(media.eventId, event.id)),
    ).toEqual([]);
    expect(files.some((file) => bucket.objects.has(file.originalKey))).toBe(
      false,
    );
    expect(await revision(event.id)).toBe(2);
  });

  it("przy błędzie storage zostawia rekordy i zwraca błąd", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id);
    const broken = vi
      .spyOn(bucket, "delete")
      .mockRejectedValueOnce(new Error("R2"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await moderateMedia(db, storage, {
      eventId: event.id,
      mediaIds: [file.id],
      action: "delete",
    });

    expect(result.ok).toBe(false);
    expect(await mediaById(file.id)).toBeDefined();
    expect(await revision(event.id)).toBe(0);
    broken.mockRestore();
    log.mockRestore();
  });

  it("ukryty plik znika z galerii, „Moich” i linków do pobrania", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id);
    await moderateMedia(db, storage, {
      eventId: event.id,
      mediaIds: [file.id],
      action: "hide",
    });

    for (const filter of ["all", "mine"] as const) {
      const page = await listGallery(db, storage, event, {
        filter,
        guestId: file.guestId,
      });
      expect(page.items).toEqual([]);
    }
    await expect(
      listDownloadFiles(db, storage, event, {
        mediaIds: [file.id],
        guestId: file.guestId,
      }),
    ).resolves.toMatchObject({ files: [], missingIds: [file.id] });
  });
});

async function seedWishWithAttachment(
  status: "pending" | "visible" | "hidden",
) {
  const event = await seedEvent(db);
  const wish = await seedWish(db, event.id, { status });
  const file = await seedMedia(db, bucket, event.id, {
    status,
    wishId: wish.id,
  });
  return { event, wish, file };
}

describe("moderateWish", () => {
  it.each<[ModerationAction, "pending" | "visible" | "hidden", string, number]>(
    [
      ["approve", "pending", "visible", 0],
      ["hide", "pending", "hidden", 1],
      ["hide", "visible", "hidden", 1],
      ["show", "hidden", "visible", 1],
    ],
  )(
    "%s zmienia wpis i załącznik (%s → %s)",
    async (action, from, to, bumps) => {
      const { event, wish, file } = await seedWishWithAttachment(from);

      await moderateWish(
        db,
        storage,
        { eventId: event.id, wishId: wish.id, action },
        NOW,
      );

      const publishedAt = action === "approve" ? NOW : 1_000;
      expect(await wishById(wish.id)).toMatchObject({
        status: to,
        publishedAt,
      });
      expect(await mediaById(file.id)).toMatchObject({
        status: to,
        publishedAt,
      });
      expect(await revision(event.id)).toBe(bumps);
      if (to === "hidden") {
        const page = await listWishes(db, storage, event, {
          guestId: wish.guestId,
        });
        expect(page.items).toEqual([]);
      }
    },
  );

  it("usuwa wpis z załącznikiem", async () => {
    const { event, wish, file } = await seedWishWithAttachment("visible");
    await moderateWish(db, storage, {
      eventId: event.id,
      wishId: wish.id,
      action: "delete",
    });
    expect(await wishById(wish.id)).toBeUndefined();
    expect(await mediaById(file.id)).toBeUndefined();
    expect(bucket.objects.has(file.originalKey)).toBe(false);
    expect(await revision(event.id)).toBe(1);
  });

  it("pomija szkic i obce wydarzenie", async () => {
    const event = await seedEvent(db);
    const other = await seedEvent(db);
    const draft = await seedWish(db, event.id, {
      status: "draft",
      publishedAt: null,
    });
    const foreign = await seedWish(db, other.id);
    for (const wishId of [draft.id, foreign.id]) {
      for (const action of ["approve", "hide", "show", "delete"] as const) {
        await moderateWish(db, storage, { eventId: event.id, wishId, action });
      }
    }
    expect(await wishById(draft.id)).toEqual(draft);
    expect(await wishById(foreign.id)).toEqual(foreign);
    expect(await revision(event.id)).toBe(0);
  });
});

describe("edycja wpisu przez gościa", () => {
  it.each([
    { approval: true, from: "visible", to: "pending", bumps: 1 },
    { approval: true, from: "hidden", to: "hidden", bumps: 0 },
    { approval: true, from: "pending", to: "pending", bumps: 0 },
    { approval: false, from: "visible", to: "visible", bumps: 1 },
  ] as const)(
    "akceptacja=$approval: $from → $to",
    async ({ approval, from, to, bumps }) => {
      const { event, wish, file } = await seedWishWithAttachment(from);

      const response = await updateWish(
        db,
        { ...event, requireApproval: approval },
        wish.id,
        { guestId: wish.guestId, body: "Nowa treść" },
        wish.createdAt,
      );

      await expect(response.json()).resolves.toEqual({ status: to });
      expect(await wishById(wish.id)).toMatchObject({
        status: to,
        body: "Nowa treść",
      });
      expect((await mediaById(file.id)).status).toBe(to);
      expect(await revision(event.id)).toBe(bumps);
    },
  );
});

describe("listy moderacji", () => {
  it("strony po 60, kursor rozszerza listę; autor mimo wyłączonych podpisów", async () => {
    const event = await seedEvent(db, { showAuthor: false });
    for (let index = 0; index < 130; index++) {
      await seedMedia(db, bucket, event.id, {
        publishedAt: 1_000 + index,
        guestName: "Kuba",
      });
    }

    const first = await listModerationMedia(db, storage, event, {
      status: "visible",
    });
    expect(first.items).toHaveLength(60);
    expect(first.items[0].authorName).toBe("Kuba");

    const [publishedAt, id] = first.nextCursor!.split("_");
    const second = await listModerationMedia(db, storage, event, {
      status: "visible",
      cursor: { publishedAt: Number(publishedAt), id },
    });
    expect(second.items).toHaveLength(120);
    expect(second.items.slice(0, 60).map((item) => item.id)).toEqual(
      first.items.map((item) => item.id),
    );
    expect(second.nextCursor).not.toBeNull();
  });

  it("wpisy w danym statusie z załącznikiem", async () => {
    const { event, file } = await seedWishWithAttachment("hidden");
    const page = await listModerationWishes(db, storage, event, {
      status: "hidden",
    });
    expect(page.items.map((item) => item.attachment?.id)).toEqual([file.id]);
  });
});

describe("statystyki", () => {
  it("liczy pliki galerii, gości i zajęte miejsce z załącznikami", async () => {
    const event = await seedEvent(db);
    const guestId = crypto.randomUUID();
    await seedMedia(db, bucket, event.id, { guestId });
    await seedMedia(db, bucket, event.id, {
      guestId,
      kind: "video",
      status: "pending",
      thumbKey: null,
      sizeBytes: 500,
    });
    await seedMedia(db, bucket, event.id, { status: "uploading" });
    const wish = await seedWish(db, event.id, { guestId, status: "pending" });
    await seedMedia(db, bucket, event.id, { guestId, wishId: wish.id });
    await seedWish(db, event.id);
    await seedWish(db, event.id, { status: "draft" });

    const counts = await getEventCounts(db, event.id);
    expect(counts.media.photo).toEqual({ pending: 0, visible: 1, hidden: 0 });
    expect(counts.media.video).toEqual({ pending: 1, visible: 0, hidden: 0 });
    expect(counts.wishes).toEqual({ pending: 1, visible: 1, hidden: 0 });
    expect(counts.pending).toBe(2);
    await expect(getEventUsage(db, event.id)).resolves.toEqual({
      guests: 2,
      bytes: 2_500 + 2 * THUMB_BYTES_ESTIMATE,
    });
  });

  it("puste wydarzenie ma zera", async () => {
    const event = await seedEvent(db);
    await expect(getEventUsage(db, event.id)).resolves.toEqual({
      guests: 0,
      bytes: 0,
    });
  });
});

describe("updateEventSettings", () => {
  it("nie rusza linku, a rewizję podbija tylko zmiana podpisów", async () => {
    const event = await seedEvent(db);
    const settings = {
      id: event.id,
      name: "Nowa nazwa",
      type: event.type,
      eventDate: undefined,
      status: "closed" as const,
      uploadClosesAt: NOW,
      allowDownload: false,
      requireApproval: true,
      showAuthor: true,
      guestbookEnabled: false,
      maxVideoSeconds: 120,
      retentionMonths: 12,
      organizerContact: "ania@example.com",
      ...parseEventLimits(null),
    };

    await updateEventSettings(db, settings);
    const [saved] = await db
      .select()
      .from(events)
      .where(eq(events.id, event.id));
    expect(saved).toMatchObject({
      name: "Nowa nazwa",
      slug: event.slug,
      token: event.token,
      status: "closed",
      contentRevision: 0,
    });

    await updateEventSettings(db, { ...settings, showAuthor: false });
    expect(await revision(event.id)).toBe(1);
  });
});

/** Następne usunięcie w storage się nie uda (i nie zaśmieci logu). */
function breakStorage() {
  const spies = [
    vi.spyOn(bucket, "delete").mockRejectedValueOnce(new Error("R2")),
    vi.spyOn(console, "error").mockImplementation(() => {}),
  ];
  return () => spies.forEach((spy) => spy.mockRestore());
}

const errorCode = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;

describe("usuwanie przez gościa", () => {
  const removeOwn = (
    event: Parameters<typeof deleteOwnMedia>[2],
    file: { id: string; guestId: string },
  ) => deleteOwnMedia(db, storage, event, file.id, file.guestId);

  it.each([
    ["plik z galerii: podbija rewizję", "visible", false, 1],
    ["załącznik w wysyłce: bez rewizji", "uploading", true, 0],
    ["załącznik zastąpiony: bez rewizji", "failed", true, 0],
  ] as const)("%s", async (_name, status, attached, bumps) => {
    const event = await seedEvent(db);
    const wish = await seedWish(db, event.id, { status: "draft" });
    const file = await seedMedia(db, bucket, event.id, {
      wishId: attached ? wish.id : null,
      status,
    });
    expect((await removeOwn(event, file)).status).toBe(204);
    expect(await mediaById(file.id)).toBeUndefined();
    expect(await revision(event.id)).toBe(bumps);
  });

  it("wysyłka potwierdzona w trakcie usuwania: rewizja rośnie", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id, {
      status: "uploading",
    });
    const spy = vi.spyOn(bucket, "delete").mockImplementationOnce(async () => {
      await db
        .update(media)
        .set({ status: "visible" })
        .where(eq(media.id, file.id));
    });
    expect((await removeOwn(event, file)).status).toBe(204);
    spy.mockRestore();
    expect(await revision(event.id)).toBe(1);
  });

  it("przyjętego załącznika nie usuwa się osobno", async () => {
    const { event, file } = await seedWishWithAttachment("visible");
    const response = await removeOwn(event, file);
    expect(await errorCode(response)).toBe("MEDIA_NOT_FOUND");
    expect(await mediaById(file.id)).toBeDefined();
  });

  it("plik: błąd storage zostawia rekord i zwraca DELETE_FAILED", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id);
    const restore = breakStorage();
    const response = await removeOwn(event, file);
    restore();
    expect(await errorCode(response)).toBe("DELETE_FAILED");
    expect(await mediaById(file.id)).toBeDefined();
    expect(await revision(event.id)).toBe(0);
  });

  it("wpis: podbija rewizję, a przy błędzie storage zostaje z załącznikiem", async () => {
    const { event, wish, file } = await seedWishWithAttachment("visible");
    const remove = () =>
      deleteWish(db, storage, event, wish.id, wish.guestId, wish.createdAt);

    const restore = breakStorage();
    const failed = await remove();
    restore();
    expect(await errorCode(failed)).toBe("DELETE_FAILED");
    expect(await wishById(wish.id)).toBeDefined();
    expect(await mediaById(file.id)).toBeDefined();
    expect(await revision(event.id)).toBe(0);

    expect((await remove()).status).toBe(204);
    expect(await wishById(wish.id)).toBeUndefined();
    expect(await revision(event.id)).toBe(1);
  });

  it("szkic: usunięcie i publikacja bez załącznika nie podbijają rewizji", async () => {
    const event = await seedEvent(db);
    for (const action of [deleteWish, publishWithoutAttachment]) {
      const wish = await seedWish(db, event.id, {
        status: "draft",
        publishedAt: null,
      });
      const file = await seedMedia(db, bucket, event.id, {
        status: "uploading",
        wishId: wish.id,
      });
      const response = await action(db, storage, event, wish.id, wish.guestId);
      expect(response.status).toBe(204);
      expect(await mediaById(file.id)).toBeUndefined();
    }
    expect(await revision(event.id)).toBe(0);
  });
});

describe("completeUpload", () => {
  it("spóźnione potwierdzenie nie przywraca pliku ukrytego w międzyczasie", async () => {
    const event = await seedEvent(db);
    const file = await seedMedia(db, bucket, event.id, {
      status: "uploading",
      publishedAt: null,
      sizeBytes: 1,
    });
    // Między odczytem rekordu a zapisem: inne potwierdzenie i ukrycie.
    const head = vi.spyOn(bucket, "head").mockImplementationOnce(async () => {
      await db
        .update(media)
        .set({ status: "hidden" })
        .where(eq(media.id, file.id));
      return { size: 1 };
    });

    await expect(
      completeUpload(db, storage, event, file.id, file.guestId),
    ).resolves.toEqual({ status: "hidden" });
    expect((await mediaById(file.id)).status).toBe("hidden");
    head.mockRestore();
  });
});
