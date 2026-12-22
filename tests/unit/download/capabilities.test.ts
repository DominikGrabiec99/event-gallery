import { describe, expect, it } from "vitest";
import {
  detectDownloadMode,
  type DownloadEnv,
} from "@/features/download/capabilities";

const pointer =
  (...matching: string[]) =>
  (query: string) =>
    matching.includes(query);

const phone: DownloadEnv = {
  matchMedia: pointer("(pointer: coarse)"),
  canShare: () => true,
};

describe("detectDownloadMode", () => {
  it("telefon z Web Share → share, bez niego → anchor", () => {
    expect(detectDownloadMode(phone)).toBe("share");
    expect(detectDownloadMode({ ...phone, canShare: undefined })).toBe(
      "anchor",
    );
    expect(detectDownloadMode({ ...phone, canShare: () => false })).toBe(
      "anchor",
    );
  });

  it("canShare rzucające błąd oznacza brak udostępniania", () => {
    const canShare = () => {
      throw new TypeError("nope");
    };
    expect(detectDownloadMode({ ...phone, canShare })).toBe("anchor");
  });

  it("komputer (także z ekranem dotykowym) → zip", () => {
    for (const matchMedia of [
      pointer("(any-pointer: fine)"),
      pointer("(pointer: coarse)", "(any-pointer: fine)"),
    ]) {
      expect(detectDownloadMode({ ...phone, matchMedia })).toBe("zip");
    }
  });

  it("userAgentData.mobile wystarcza, by uznać telefon", () => {
    expect(
      detectDownloadMode({
        ...phone,
        matchMedia: pointer("(any-pointer: fine)"),
        userAgentDataMobile: true,
      }),
    ).toBe("share");
  });
});
