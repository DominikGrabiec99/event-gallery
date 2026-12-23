import { describe, expect, it } from "vitest";
import { packLimits, splitIntoPacks } from "@/features/download/packs";
import { downloadLimits, parseEventLimits } from "@/lib/validation/limits";

const sizes = (packs: { sizeBytes: number }[][]) =>
  packs.map((pack) => pack.map((file) => file.sizeBytes));
const files = (...values: number[]) =>
  values.map((sizeBytes) => ({ sizeBytes }));

const defaults = downloadLimits({ limits: parseEventLimits(null) });

describe("splitIntoPacks", () => {
  it("dzieli po liczbie plików", () => {
    const packs = splitIntoPacks(
      files(...Array<number>(31).fill(1)),
      packLimits("share", defaults),
    );
    expect(packs.map((pack) => pack.length)).toEqual([15, 15, 1]);
  });

  it("dzieli po rozmiarze, a plik ponad limit idzie sam", () => {
    const packs = splitIntoPacks(files(4, 6, 1, 20, 2), {
      maxFiles: 10,
      maxBytes: 10,
    });
    expect(sizes(packs)).toEqual([[4, 6], [1], [20], [2]]);
  });

  it("pusta lista to brak paczek", () => {
    expect(splitIntoPacks([], packLimits("zip", defaults))).toEqual([]);
  });
});

describe("packLimits", () => {
  const custom = { sharePackFiles: 2, sharePackMb: 50, zipPackMb: 100 };
  const MB = 1024 * 1024;

  it("bierze liczby z ustawień wydarzenia", () => {
    expect(packLimits("share", custom)).toEqual({
      maxFiles: 2,
      maxBytes: 50 * MB,
    });
    expect(packLimits("zip", custom)).toEqual({
      maxFiles: Infinity,
      maxBytes: 100 * MB,
    });
  });

  it("pobierania po kolei nie ogranicza", () => {
    expect(packLimits("anchor", custom)).toEqual({
      maxFiles: Infinity,
      maxBytes: Infinity,
    });
  });
});
