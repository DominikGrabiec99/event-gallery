import { describe, expect, it } from "vitest";
import {
  describeUploadLimits,
  LIMIT_NAMES,
  LIMITS,
  parseEventLimits,
  serializeEventLimits,
  uploadLimits,
} from "@/lib/validation/limits";

const defaults = parseEventLimits(null);

describe("LIMITS", () => {
  it.each(LIMIT_NAMES)("%s: domyślna mieści się w zakresie", (name) => {
    const { min, max, default: fallback } = LIMITS[name];
    expect(fallback).toBeGreaterThanOrEqual(min);
    expect(fallback).toBeLessThanOrEqual(max);
  });

  it("domyślne wartości są takie jak przed ustawieniami", () => {
    expect(defaults).toEqual({
      photoMb: 30,
      videoMb: 200,
      uploadsPerGuestHour: 300,
      uploadsPerNetworkHour: 3000,
      wishesPerGuestHour: 30,
      wishMaxChars: 1000,
      sharePackFiles: 15,
      sharePackMb: 300,
      zipPackMb: 2048,
    });
    expect(LIMITS.maxVideoSeconds.default).toBe(60);
  });
});

describe("parseEventLimits", () => {
  it.each(["", "{zepsuty", "null", "7", '"tekst"', "[1,2]", "{}"])(
    "%j daje wartości domyślne",
    (raw) => {
      expect(parseEventLimits(raw)).toEqual(defaults);
    },
  );

  it.each([["10"], [10.5], [0], [101], [null]])(
    "złe pole %j zastępuje tylko je",
    (photoMb) => {
      expect(
        parseEventLimits(JSON.stringify({ photoMb, videoMb: 50 })),
      ).toEqual({ ...defaults, videoMb: 50 });
    },
  );
});

describe("serializeEventLimits", () => {
  it("same domyślne to null", () => {
    expect(serializeEventLimits(defaults)).toBeNull();
  });

  it("zapisuje tylko różnice", () => {
    const raw = serializeEventLimits({ ...defaults, photoMb: 5 });
    expect(raw).toBe('{"photoMb":5}');
    expect(parseEventLimits(raw)).toEqual({ ...defaults, photoMb: 5 });
  });
});

describe("limity gościa", () => {
  const event = {
    limits: { ...defaults, photoMb: 12, videoMb: 90 },
    maxVideoSeconds: 45,
  };

  it("nie zawierają limitów godzinowych", () => {
    expect(uploadLimits(event)).toEqual({
      photoMb: 12,
      videoMb: 90,
      maxVideoSeconds: 45,
    });
  });

  it("opis pokazuje aktualne liczby", () => {
    expect(describeUploadLimits(uploadLimits(event))).toBe(
      "zdjęcia do 12 MB, filmy do 45 s i 90 MB",
    );
  });
});
