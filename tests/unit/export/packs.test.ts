import { describe, expect, it } from "vitest";
import { lostFiles, planPacks, recordPack } from "@/features/export/packs";
import {
  addWishesStamps,
  isExportKey,
  readSavedPacks,
  readWishesStamps,
  writeSavedPacks,
} from "@/features/export/saved-packs";
import type { SavedPack } from "@/lib/validation/export";

const files = (...ids: string[]) => ids.map((id) => ({ id, sizeBytes: 40 }));

const savedPack = (
  number: number,
  ids: string[],
  overrides: Partial<SavedPack> = {},
): SavedPack => ({
  number,
  ids,
  failedIds: [],
  lost: [],
  bytes: ids.length * 40,
  savedAt: 1,
  unpublished: false,
  confirmed: true,
  wishesFailed: false,
  ...overrides,
});

const plan = (list: string[], saved: SavedPack[] = []) =>
  planPacks(files(...list), saved, 100).map((pack) => [
    pack.number,
    pack.ids.join(""),
    pack.saved ? "saved" : pack.missing ? "missing" : "new",
  ]);

describe("planPacks", () => {
  it("dzieli po rozmiarze, a za duży plik daje osobno", () => {
    expect(plan(["a", "b", "c", "d", "e"])).toEqual([
      [1, "ab", "new"],
      [2, "cd", "new"],
      [3, "e", "new"],
    ]);
    expect(planPacks([{ id: "x", sizeBytes: 500 }], [], 100)[0]).toMatchObject({
      number: 1,
      ids: ["x"],
    });
  });

  it("zostawia pobrane paczki, a resztę układa w wolnych numerach", () => {
    expect(plan(["a", "b", "c", "d", "e"], [savedPack(2, ["a", "c"])])).toEqual(
      [
        [1, "bd", "new"],
        [2, "ac", "saved"],
        [3, "e", "new"],
      ],
    );
  });

  it("nowy plik trafia do niepobranej paczki, nie do pobranej", () => {
    const saved = [savedPack(1, ["a", "b"])];
    expect(plan(["a", "b", "c"], saved)).toEqual([
      [1, "ab", "saved"],
      [2, "c", "new"],
    ]);
    expect(plan(["a", "b", "c", "d"], saved)[1]).toEqual([2, "cd", "new"]);
  });

  it("usunięty plik nie rusza pobranej paczki i znika z reszty", () => {
    expect(plan(["a", "c"], [savedPack(1, ["a", "b"])])).toEqual([
      [1, "ab", "saved"],
      [2, "c", "new"],
    ]);
  });

  it("węższy zakres (bez ukrytych) nie gubi ani nie dubluje plików", () => {
    const saved = [savedPack(1, ["a", "ukryty"], { unpublished: true })];
    expect(plan(["a", "b"], saved)).toEqual([
      [1, "aukryty", "saved"],
      [2, "b", "new"],
    ]);
  });

  it("nieudane pliki tworzą na końcu paczkę brakujących", () => {
    const saved = [savedPack(1, ["a"], { failedIds: ["b"] })];
    expect(plan(["a", "b", "c"], saved)).toEqual([
      [1, "a", "saved"],
      [2, "c", "new"],
      [3, "b", "missing"],
    ]);
  });
});

describe("pliki nie do pobrania", () => {
  const lost = [{ id: "x", name: "x.jpg", author: "Ola" }];
  /** Paczka 2 nic nie zapisała, a jej ponowienie jako brakującej też. */
  const saved = [
    savedPack(1, ["a"]),
    savedPack(2, [], { failedIds: ["x"] }),
    savedPack(3, [], { failedIds: ["x"], lost }),
  ];

  it("nie wracają do paczek i nie blokują nowych plików", () => {
    expect(plan(["a", "x", "b"], saved)).toEqual([
      [1, "a", "saved"],
      [2, "", "saved"],
      [3, "", "saved"],
      [4, "b", "new"],
    ]);
    expect(lostFiles(files("a", "x"), saved)).toEqual(lost);
  });

  it("znikają po usunięciu z listy albo po udanym pobraniu", () => {
    expect(lostFiles(files("a"), saved)).toEqual([]);
    expect(lostFiles(files("x"), [...saved, savedPack(4, ["x"])])).toEqual([]);
  });

  it("pusta paczka z samymi brakami zostaje zapisana", () => {
    const pack = savedPack(1, [], { failedIds: ["x"] });
    expect(recordPack([], pack, { again: false }).saved).toEqual([pack]);
    expect(plan(["x", "b"], [pack])).toEqual([
      [1, "", "saved"],
      [2, "b", "new"],
      [3, "x", "missing"],
    ]);
  });
});

describe("recordPack", () => {
  it("ponowne pobranie zastępuje paczkę i pamięta braki", () => {
    const saved = [savedPack(1, ["a"], { failedIds: ["b", "c"] })];
    const again = savedPack(1, ["a", "c"], { failedIds: ["d"], savedAt: 2 });
    expect(recordPack(saved, again, { again: true })).toEqual({
      number: 1,
      saved: [{ ...again, failedIds: ["b", "d"] }],
    });
  });

  it("usuwa paczkę, z której nic nie zostało", () => {
    expect(
      recordPack([savedPack(1, ["a"])], savedPack(1, []), { again: true }),
    ).toEqual({ number: 1, saved: [] });
  });

  it("nie nadpisuje paczki zapisanej w drugiej karcie", () => {
    const other = savedPack(1, ["a"]);
    const mine = savedPack(1, ["b"], { savedAt: 2 });
    expect(recordPack([other], mine, { again: false })).toEqual({
      number: 2,
      saved: [other, { ...mine, number: 2 }],
    });
  });

  it("te same pliki z drugiej karty to jedna paczka", () => {
    const mine = savedPack(1, ["b", "a"], { savedAt: 2 });
    expect(
      recordPack([savedPack(1, ["a", "b"])], mine, { again: false }),
    ).toEqual({ number: 1, saved: [mine] });
  });
});

describe("zapis pobranych paczek", () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
    };
  };

  it("zapisuje i czyta per wydarzenie", () => {
    const storage = memory();
    writeSavedPacks("e1", [savedPack(1, ["a"])], storage);
    expect(readSavedPacks("e1", storage)).toEqual([savedPack(1, ["a"])]);
    expect(readSavedPacks("e2", storage)).toEqual([]);
  });

  it("dopisuje skróty pobranych spisów bez powtórzeń", () => {
    const storage = memory();
    addWishesStamps("e1", ["a"], storage);
    expect(addWishesStamps("e1", ["b", "a"], storage)).toEqual(["a", "b"]);
    expect(readWishesStamps("e1", storage)).toEqual(["a", "b"]);
    expect(readWishesStamps("e2", storage)).toEqual([]);
  });

  it("rozpoznaje zmiany zapisu swojego wydarzenia", () => {
    expect(isExportKey("e1", "eg_export_e1")).toBe(true);
    expect(isExportKey("e1", "eg_export_wishes_e1")).toBe(true);
    expect(isExportKey("e1", null)).toBe(true);
    expect(isExportKey("e1", "eg_export_e2")).toBe(false);
  });

  it.each(["{zepsute", '{"number":1}', '[{"number":"1"}]'])(
    "uszkodzony zapis %s = brak paczek",
    (raw) => {
      const storage = memory();
      storage.map.set("eg_export_e1", raw);
      expect(readSavedPacks("e1", storage)).toEqual([]);
    },
  );

  it("niedostępny storage niczego nie psuje", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    const storage = { getItem: blocked, setItem: blocked };
    expect(readSavedPacks("e1", storage)).toEqual([]);
    expect(() => writeSavedPacks("e1", [], storage)).not.toThrow();
  });
});
