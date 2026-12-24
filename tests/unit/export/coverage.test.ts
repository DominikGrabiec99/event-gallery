import { describe, expect, it } from "vitest";
import {
  hasUnconfirmedPack,
  missingFiles,
  wishesCoverage,
} from "@/features/export/coverage";
import type { SavedPack } from "@/lib/validation/export";

const pack = (
  ids: string[],
  overrides: Partial<SavedPack> = {},
): SavedPack => ({
  number: 1,
  ids,
  failedIds: [],
  lost: [],
  bytes: 1,
  savedAt: 1,
  unpublished: true,
  confirmed: true,
  wishesFailed: false,
  ...overrides,
});

const files = ["a", "b", "c"].map((id) => ({ id, sizeBytes: 1 }));

describe("missingFiles", () => {
  it("liczy pliki spoza paczek, także nieudane i „nie do pobrania”", () => {
    expect(missingFiles(files, [])).toBe(3);
    const lost = [{ id: "c", name: "c.jpg", author: null }];
    expect(missingFiles(files, [pack(["a"], { failedIds: ["b"], lost })])).toBe(
      2,
    );
    expect(missingFiles(files, [pack(["a"]), pack(["b", "c"])])).toBe(0);
    expect(missingFiles([], [pack(["stary"])])).toBe(0);
  });
});

it("niepotwierdzona jest tylko niepusta paczka bez okna zapisu", () => {
  expect(hasUnconfirmedPack([pack(["a"])])).toBe(false);
  expect(hasUnconfirmedPack([pack([], { confirmed: false })])).toBe(false);
  expect(hasUnconfirmedPack([pack(["a"], { confirmed: false })])).toBe(true);
});

describe("wishesCoverage", () => {
  const state = (downloaded: string[]) => ({ current: "nowy", downloaded });

  it.each([
    [["nowy"], true, "current"],
    [["stary"], false, "outdated"],
    [[], true, "missing"],
    [[], false, "current"],
  ])("pobrane %j, oczekiwany %s → %s", (downloaded, expected, result) => {
    expect(wishesCoverage(state(downloaded), expected)).toBe(result);
  });
});
