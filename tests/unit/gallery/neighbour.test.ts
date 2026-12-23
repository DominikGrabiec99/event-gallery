import { describe, expect, it } from "vitest";
import { neighbourAfterRemoval } from "@/features/gallery/neighbour";

const before = ["a", "b", "c", "d"];

describe("neighbourAfterRemoval", () => {
  it.each([
    ["b", ["a", "c", "d"], "c"],
    ["d", ["a", "b", "c"], "c"],
    ["b", ["a", "d"], "a"],
    ["a", ["d"], "d"],
    ["a", [], null],
    ["x", ["a"], null],
  ])("usunięty %s, zostały %j → %s", (removed, left, expected) => {
    expect(neighbourAfterRemoval(before, removed, new Set(left))).toBe(
      expected,
    );
  });
});
