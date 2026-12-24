import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readPrintBook } from "@/features/export/book";
import { bookAttachments } from "@/features/export/book-attachments";
import {
  exportWishes,
  listExportFiles,
  listExportLinks,
  wishesSummary,
} from "@/features/export/server";
import { wishes } from "@/lib/db/schema";
import { cursorSchema } from "@/lib/validation/feed";
import {
  createTestDb,
  createTestStorage,
  seedEvent,
  seedMedia,
  seedWish,
} from "../../helpers/db";

vi.mock("@/features/admin/auth", () => ({ requireAdmin: async () => {} }));

const ctx = await createTestDb();
const { bucket, storage } = createTestStorage();
afterAll(() => ctx.dispose());

const exportText = async (
  event: Parameters<typeof exportWishes>[1],
  unpublished: boolean,
) => (await exportWishes(ctx.db, event, unpublished)).text;

/** 17.06.2028, 21:00 czasu polskiego. */
const BASE = Date.UTC(2028, 5, 17, 19, 0, 0);

async function seed() {
  const event = await seedEvent(ctx.db, { showAuthor: false });
  const file = (overrides = {}) =>
    seedMedia(ctx.db, bucket, event.id, {
      guestName: "Ola",
      createdAt: BASE,
      ...overrides,
    });
  const wish = (overrides = {}) =>
    seedWish(ctx.db, event.id, { createdAt: BASE, ...overrides });
  const attached = async (
    status: "visible" | "pending" | "hidden" | "draft",
    overrides = {},
  ) => {
    const record = await wish({ status, guestName: "Zośka", body: status });
    const attachment = await file({
      wishId: record.id,
      status: status === "draft" ? "visible" : status,
      ...overrides,
    });
    return attachment;
  };
  return {
    event,
    wish,
    visible: await file(),
    pending: await file({ status: "pending" }),
    hidden: await file({ status: "hidden" }),
    uploading: await file({ status: "uploading" }),
    failed: await file({ status: "failed" }),
    wishVisible: await attached("visible"),
    wishPending: await attached("pending"),
    wishHidden: await attached("hidden"),
    wishDraft: await attached("draft"),
    wishUnfinished: await attached("visible", { status: "uploading" }),
  };
}

const ids = (records: { id: string }[]) => records.map((r) => r.id).sort();

describe("lista i linki eksportu", () => {
  it("domyślnie tylko widoczne; po włączeniu także ukryte i oczekujące", async () => {
    const data = await seed();
    const list = async (unpublished: boolean) =>
      ids((await listExportFiles(ctx.db, data.event, { unpublished })).items);

    expect(await list(false)).toEqual(ids([data.visible, data.wishVisible]));
    expect(await list(true)).toEqual(
      ids([
        data.visible,
        data.pending,
        data.hidden,
        data.wishVisible,
        data.wishPending,
        data.wishHidden,
      ]),
    );
  });

  it("układa foldery według statusu i podpisuje autora mimo wyłączonych podpisów", async () => {
    const data = await seed();
    const expected = [
      [data.visible, "", "ola"],
      [data.pending, "oczekujace/", "ola"],
      [data.hidden, "ukryte/", "ola"],
      [data.wishVisible, "ksiega-gosci/", "zoska"],
      [data.wishPending, "ksiega-gosci/oczekujace/", "zoska"],
      [data.wishHidden, "ksiega-gosci/ukryte/", "zoska"],
    ] as const;
    const { files, missingIds } = await listExportLinks(
      ctx.db,
      storage,
      data.event,
      {
        mediaIds: expected.map(([record]) => record.id),
        includeUnpublished: true,
      },
    );

    expect(missingIds).toEqual([]);
    expect(files.map((file) => file.filename)).toEqual(
      expected.map(
        ([record, folder, author]) =>
          `${folder}2028-06-17_21-00-00_${author}_${record.id.slice(0, 8)}.jpg`,
      ),
    );
    // Nazwa w Content-Disposition nie zawiera folderu.
    expect(files[5].url).not.toContain("ukryte");
  });

  it("o załączniku decyduje status wpisu", async () => {
    const event = await seedEvent(ctx.db);
    const wish = await seedWish(ctx.db, event.id, { status: "hidden" });
    const record = await seedMedia(ctx.db, bucket, event.id, {
      wishId: wish.id,
      status: "visible",
    });
    const list = async (unpublished: boolean) =>
      (await listExportFiles(ctx.db, event, { unpublished })).items;

    expect(await list(false)).toEqual([]);
    expect(ids(await list(true))).toEqual([record.id]);
  });

  it("cudze, niedozwolone i nieistniejące id trafiają do missingIds", async () => {
    const data = await seed();
    const other = await seed();
    const unknown = crypto.randomUUID();
    const mediaIds = [
      other.visible.id,
      other.wishVisible.id,
      data.hidden.id,
      data.uploading.id,
      data.wishDraft.id,
      unknown,
    ];
    const result = await listExportLinks(ctx.db, storage, data.event, {
      mediaIds,
      includeUnpublished: false,
    });
    expect(result).toEqual({ files: [], missingIds: mediaIds });
  });

  it("stronicuje po (createdAt, id) także przy tym samym czasie", async () => {
    const event = await seedEvent(ctx.db);
    const records = [];
    for (const createdAt of [BASE, BASE, BASE, BASE + 1, BASE - 1]) {
      records.push(
        // Późniejsza akceptacja (publishedAt) nie zmienia kolejności.
        await seedMedia(ctx.db, bucket, event.id, {
          createdAt,
          publishedAt: Math.round(Math.random() * BASE),
        }),
      );
    }
    const found: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof listExportFiles>> =
        await listExportFiles(
          ctx.db,
          event,
          {
            unpublished: false,
            cursor: cursor ? cursorSchema.parse(cursor) : undefined,
          },
          2,
        );
      found.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);

    expect(pages).toBe(3);
    expect(found).toEqual(
      [...records]
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
        .map((record) => record.id),
    );
  });
});

describe("wpisy.txt", () => {
  it("ma BOM, CRLF, sekcje statusów, kolejność i nazwy załączników", async () => {
    const event = await seedEvent(ctx.db, { name: "Wesele" });
    const wish = (guestName: string, overrides = {}) =>
      seedWish(ctx.db, event.id, {
        guestName,
        createdAt: BASE,
        ...overrides,
      });
    await wish("Druga", { createdAt: BASE + 60_000, body: "Raz\nDwa\r\nTrzy" });
    const first = await wish("Pierwsza");
    await wish("Czeka", { status: "pending" });
    await wish("Schowana", { status: "hidden" });
    await wish("Szkic", { status: "draft" });
    const attachment = await seedMedia(ctx.db, bucket, event.id, {
      wishId: first.id,
      createdAt: BASE,
    });

    const text = await exportText(event, true);
    expect(text.startsWith("\uFEFFKsięga gości: Wesele\r\n")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(text).toContain("Raz\r\nDwa\r\nTrzy");
    expect(text).toMatch(/17 czerwca 2028.{1,3}21:00/);
    expect(text).toContain(
      `Załącznik: ksiega-gosci/2028-06-17_21-00-00_pierwsza_${attachment.id.slice(0, 8)}.jpg`,
    );
    expect(text).not.toContain("Szkic");
    const order = [
      "Wpisy widoczne w księdze (2)",
      "Pierwsza",
      "Druga",
      "Wpisy oczekujące na akceptację (1)",
      "Czeka",
      "Wpisy ukryte (1)",
      "Schowana",
    ].map((part) => text.indexOf(part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);

    const published = await exportText(event, false);
    expect(published).not.toContain("Czeka");
    expect(published).not.toContain("Schowana");
  });

  it("informuje o braku wpisów", async () => {
    const event = await seedEvent(ctx.db);
    expect(await exportText(event, false)).toContain("Brak wpisów.");
  });
});

describe("skrót spisu wpisów", () => {
  it("zmienia się po dodaniu, edycji, ukryciu, zatwierdzeniu i usunięciu", async () => {
    const event = await seedEvent(ctx.db);
    const seen: string[] = [];
    const stamp = async (unpublished = false) =>
      (await wishesSummary(ctx.db, event, unpublished)).wishesStamp;
    const changed = async () => {
      const next = await stamp();
      expect(seen).not.toContain(next);
      seen.push(next);
    };

    await changed();
    const wish = await seedWish(ctx.db, event.id, { createdAt: BASE });
    const where = eq(wishes.id, wish.id);
    await changed();
    await ctx.db
      .update(wishes)
      .set({ body: "Sto dwadzieścia", updatedAt: BASE + 1 })
      .where(where);
    await changed();

    // Wpis czekający na akceptację nie zmienia spisu samych widocznych.
    const waiting = await seedWish(ctx.db, event.id, {
      status: "pending",
      createdAt: BASE + 2,
      body: "Czekam",
    });
    expect(await stamp()).toBe(seen.at(-1));
    const full = await stamp(true);
    expect(full).not.toBe(seen.at(-1));
    await ctx.db
      .update(wishes)
      .set({ status: "visible" })
      .where(eq(wishes.id, waiting.id));
    await changed();
    expect(await stamp(true)).not.toBe(full);

    await ctx.db.update(wishes).set({ status: "hidden" }).where(where);
    await changed();
    const hidden = await stamp(true);
    await ctx.db.delete(wishes).where(where);
    expect(await stamp(true)).not.toBe(hidden);
  });

  it("oba teksty powstają z jednego odczytu bazy", async () => {
    const event = await seedEvent(ctx.db);
    await seedWish(ctx.db, event.id);
    const select = vi.spyOn(ctx.db, "select");
    await exportWishes(ctx.db, event, true);
    expect(select).toHaveBeenCalledTimes(1);
    select.mockRestore();
  });

  it("pełny spis obejmuje też spis widocznych", async () => {
    const event = await seedEvent(ctx.db);
    await seedWish(ctx.db, event.id, { status: "hidden" });
    const { wishesStamp: visible, wishesCount } = await wishesSummary(
      ctx.db,
      event,
      false,
    );
    const { wishesStamp: all, wishesCount: allCount } = await wishesSummary(
      ctx.db,
      event,
      true,
    );
    expect([wishesCount, allCount]).toEqual([0, 1]);

    expect((await exportWishes(ctx.db, event, true)).stamps).toEqual([
      all,
      visible,
    ]);
    expect((await exportWishes(ctx.db, event, false)).stamps).toEqual([
      visible,
    ]);
  });
});

describe("readPrintBook", () => {
  it("tylko widoczne wpisy, w kolejności pisania, z podpisem", async () => {
    const event = await seedEvent(ctx.db, { showAuthor: false });
    const other = await seedEvent(ctx.db);
    const wish = (body: string, createdAt: number, overrides = {}) =>
      seedWish(ctx.db, event.id, { body, createdAt, ...overrides });
    // Zaakceptowany później niż młodszy wpis: kolejność wg pisania.
    const first = await wish("pierwszy", 1_000, { publishedAt: 9_000 });
    await wish("drugi", 2_000, { publishedAt: 3_000 });
    await wish("ukryty", 1_500, { status: "hidden" });
    await wish("oczekujący", 1_500, { status: "pending" });
    await wish("szkic", 1_500, { status: "draft", publishedAt: null });
    await seedWish(ctx.db, other.id, { body: "cudzy" });
    const file = await seedMedia(ctx.db, bucket, event.id, {
      wishId: first.id,
    });
    // Niedokończona wysyłka nie jest załącznikiem.
    await seedMedia(ctx.db, bucket, event.id, {
      wishId: first.id,
      status: "uploading",
      publishedAt: null,
    });

    const book = await readPrintBook(ctx.db, storage, event, 5_000);
    const { entries } = book;
    expect(book).toMatchObject({ pending: 1, readAt: 5_000 });
    // Skrót nie zależy od chwili odczytu, a zmienia się z treścią księgi.
    const again = await readPrintBook(ctx.db, storage, event);
    expect(again.stamp).toBe(book.stamp);
    await ctx.db
      .update(wishes)
      .set({ body: "poprawiony" })
      .where(eq(wishes.id, first.id));
    const edited = await readPrintBook(ctx.db, storage, event);
    expect(edited.stamp).not.toBe(book.stamp);

    expect(entries.map((entry) => entry.body)).toEqual(["pierwszy", "drugi"]);
    expect(entries[0]).toMatchObject({
      guestName: "Ania",
      writtenAt: 1_000,
      attachment: { id: file.id, kind: "photo", sizeBytes: 1000 },
    });
    expect(bookAttachments(entries).map((item) => item.id)).toEqual([file.id]);
  });
});
