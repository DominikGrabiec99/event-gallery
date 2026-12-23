import { describe, expect, it, vi } from "vitest";
import {
  createFeedData,
  keepMediaUrls,
  mergeFeed,
  syncFeed,
  type FeedFetcher,
} from "@/lib/hooks/feed-state";
import { encodeCursor, type FeedPage } from "@/lib/validation/feed";

type Item = {
  id: string;
  publishedAt: number;
  url: string;
  thumbUrl: string | null;
  label?: string;
};

const PAGE = 2;
const MINUTE = 60_000;

/** `n` = pozycja na osi czasu; większe n = nowszy element. */
const item = (n: number, url = `u${n}`): Item => ({
  id: `i${n}`,
  publishedAt: n * 10_000,
  url,
  thumbUrl: null,
});

/** Serwer z listą od najnowszych, stronami po 2. */
function server(initial: number[], revision = 1, pageSize = PAGE) {
  const state = { items: initial.map((n) => item(n, `new${n}`)), revision };
  const fetchPage = vi.fn<FeedFetcher<Item>>(async ({ cursor, since }) => {
    let list = [...state.items].sort(
      (a, b) => b.publishedAt - a.publishedAt || (a.id > b.id ? -1 : 1),
    );
    if (since !== undefined) {
      list = list.filter((entry) => entry.publishedAt >= since);
    }
    if (cursor) {
      const [before, beforeId] = cursor.split("_");
      list = list.filter(
        (entry) =>
          entry.publishedAt < Number(before) ||
          (entry.publishedAt === Number(before) && entry.id < beforeId),
      );
    }
    const items = list.slice(0, pageSize);
    return {
      items,
      nextCursor: list.length > pageSize ? encodeCursor(items.at(-1)!) : null,
      revision: state.revision,
    };
  });
  return { state, fetchPage };
}

function loaded(numbers: number[], now = 0) {
  return createFeedData<Item>(
    {
      items: numbers.map((n) => item(n)),
      nextCursor: null,
      revision: 1,
    } satisfies FeedPage<Item>,
    now,
  );
}

const ids = (data: { items: Item[] }) => data.items.map((entry) => entry.id);

async function sync(
  data: ReturnType<typeof loaded>,
  fetchPage: FeedFetcher<Item>,
  now = 0,
) {
  return (await syncFeed(data, fetchPage, keepMediaUrls, now))(data);
}

describe("mergeFeed", () => {
  it("podmienia znany element nowszą wersją, zostawiając linki", () => {
    const merged = mergeFeed(
      loaded([2, 1]),
      [{ ...item(1, "fresh"), label: "zatwierdzony", publishedAt: 30_000 }],
      keepMediaUrls,
      0,
    );
    expect(ids(merged)).toEqual(["i1", "i2"]);
    expect(merged.items[0]).toMatchObject({
      label: "zatwierdzony",
      url: "u1",
    });
  });
});

describe("syncFeed", () => {
  it("bez zmian pyta tylko o nowości z zakładką 5 s", async () => {
    const { fetchPage } = server([3, 2, 1]);
    const next = await sync(loaded([3, 2, 1]), fetchPage);
    expect(fetchPage).toHaveBeenCalledExactlyOnceWith({ since: 25_000 });
    expect(ids(next)).toEqual(["i3", "i2", "i1"]);
  });

  it("po zmianie rewizji przeładowuje do najstarszego wczytanego elementu", async () => {
    const { state, fetchPage } = server([6, 5, 4, 3, 2, 1]);
    state.items = state.items.filter((entry) => entry.id !== "i5");
    state.revision = 2;

    const next = await sync(loaded([6, 5, 4, 3]), fetchPage);

    expect(ids(next)).toEqual(["i6", "i4", "i3", "i2"]);
    expect(next.revision).toBe(2);
    expect(next.nextCursor).toBe(encodeCursor(item(2)));
    // Elementy, które zostały, nie dostają nowych linków.
    expect(next.items[0].url).toBe("u6");
  });

  it("usunięty najstarszy element: kończy na pierwszym starszym", async () => {
    const { state, fetchPage } = server([4, 2, 1], 2);
    state.items = state.items.filter((entry) => entry.id !== "i3");
    const next = await sync(loaded([4, 3]), fetchPage);
    expect(ids(next)).toEqual(["i4", "i2"]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("zapamiętuje rewizję z pierwszej strony przebiegu", async () => {
    const { state, fetchPage } = server([4, 3, 2, 1], 2);
    const original = fetchPage.getMockImplementation()!;
    fetchPage.mockImplementation(async (params) => {
      if (params.cursor) state.revision = 3;
      return original(params);
    });
    const next = await sync(loaded([4, 3, 2, 1]), fetchPage);
    expect(next.revision).toBe(2);
  });

  it("błąd w połowie przeładowania zostawia starą listę", async () => {
    const { fetchPage } = server([4, 3, 2, 1], 2);
    const original = fetchPage.getMockImplementation()!;
    fetchPage.mockImplementation(async (params) => {
      if (params.cursor) throw new Error("sieć");
      return original(params);
    });
    await expect(sync(loaded([4, 3, 2, 1]), fetchPage)).rejects.toThrow("sieć");
  });

  it("gdy nowości nie mieszczą się na stronie, nie ucina listy", async () => {
    const { fetchPage } = server([6, 5, 4, 3, 2, 1]);
    const next = await sync(loaded([2, 1]), fetchPage);
    expect(ids(next)).toEqual(["i6", "i5", "i4", "i3", "i2", "i1"]);
  });

  it("100 plików zaakceptowanych naraz nie wywołuje przeładowań w kółko", async () => {
    const { state, fetchPage } = server([], 1, 60);
    // 200 starszych i 100 z jednej zbiorczej akceptacji (ten sam publishedAt).
    state.items = Array.from({ length: 300 }, (_, index) => ({
      ...item(index),
      id: `i${String(index).padStart(3, "0")}`,
      publishedAt: index < 200 ? (index + 1) * 10_000 : 9_000_000,
    }));
    const all = [...state.items].sort(
      (a, b) => b.publishedAt - a.publishedAt || (a.id > b.id ? -1 : 1),
    );
    let data = createFeedData<Item>(
      { items: all, nextCursor: null, revision: 1 },
      0,
    );

    for (let cycle = 1; cycle <= 4; cycle++) {
      fetchPage.mockClear();
      data = await sync(data, fetchPage);
      // Dwie strony samego `since`, bez pełnego przeładowania.
      expect(fetchPage).toHaveBeenCalledTimes(2);
      expect(fetchPage.mock.calls.every(([params]) => params.since)).toBe(true);
      expect(ids(data)).toEqual(all.map((entry) => entry.id));
    }
  });

  it("nie trzyma linków starszych niż 45 minut", async () => {
    const { fetchPage } = server([2, 1]);
    const young = await sync(loaded([2, 1]), fetchPage, 44 * MINUTE);
    // Nakładka `since` zwraca i2 — stary link (ponad 30 min) zostaje wymieniony.
    expect(young.items.map((entry) => entry.url)).toEqual(["new2", "u1"]);

    const stale = await sync(loaded([2, 1]), fetchPage, 45 * MINUTE);
    expect(stale.items.map((entry) => entry.url)).toEqual(["new2", "new1"]);
  });

  it("pustą listę wczytuje od nowa", async () => {
    const { fetchPage } = server([1]);
    expect(ids(await sync(loaded([]), fetchPage))).toEqual(["i1"]);
  });
});
