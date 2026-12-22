import { describe, expect, it } from "vitest";
import { PACK_LIMITS, splitIntoPacks } from "@/features/download/packs";

const sizes = (packs: { sizeBytes: number }[][]) =>
  packs.map((pack) => pack.map((file) => file.sizeBytes));
const files = (...values: number[]) =>
  values.map((sizeBytes) => ({ sizeBytes }));

describe("splitIntoPacks", () => {
  it("dzieli po liczbie plików", () => {
    const packs = splitIntoPacks(
      files(...Array<number>(31).fill(1)),
      PACK_LIMITS.share,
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
    expect(splitIntoPacks([], PACK_LIMITS.zip)).toEqual([]);
  });
});
