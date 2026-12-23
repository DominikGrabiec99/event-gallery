import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatEventDate,
  formatTime,
  formatDateTime,
  formatWarsawInput,
  formatWrittenAt,
  parseWarsawInput,
} from "@/lib/format/date";

describe("formatEventDate", () => {
  it("formatuje datę po polsku, niezależnie od strefy czasowej", () => {
    expect(formatEventDate("2028-06-17")).toBe("17 czerwca 2028");
    expect(formatEventDate("2028-01-01")).toBe("1 stycznia 2028");
  });
});

describe("formatTime", () => {
  it("pokazuje godzinę w czasie polskim (lato i zima)", () => {
    expect(formatTime(Date.UTC(2028, 5, 17, 19, 14))).toBe("21:14");
    expect(formatTime(Date.UTC(2028, 0, 10, 19, 5))).toBe("20:05");
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0:00"],
    [42.3, "0:42"],
    [59.6, "1:00"],
    [125, "2:05"],
  ])("%d s → %s", (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });
});

describe("czas warszawski w polu datetime-local", () => {
  it.each([
    ["2028-06-17T21:00", "2028-06-17T19:00:00.000Z"],
    ["2028-01-17T21:00", "2028-01-17T20:00:00.000Z"],
    // Wiosenna zmiana czasu (26.03.2028): 02:30 nie istnieje → 03:30.
    ["2028-03-26T01:59", "2028-03-26T00:59:00.000Z"],
    ["2028-03-26T02:30", "2028-03-26T01:30:00.000Z"],
    ["2028-03-26T03:00", "2028-03-26T01:00:00.000Z"],
    // Jesienna (29.10.2028): 02:30 występuje dwa razy → pierwsze.
    ["2028-10-29T02:30", "2028-10-29T00:30:00.000Z"],
    ["2028-10-29T03:30", "2028-10-29T02:30:00.000Z"],
  ])("%s → %s", (local, utc) => {
    expect(new Date(parseWarsawInput(local)).toISOString()).toBe(utc);
  });

  it("działa w obie strony", () => {
    const value = "2028-06-17T00:05";
    expect(formatWarsawInput(parseWarsawInput(value))).toBe(value);
  });
});

describe("niepełny rok w polu datetime-local", () => {
  it.each([
    "0002-06-17T21:00",
    "0020-06-17T21:00",
    "0202-06-17T21:00",
    "1999-12-31T23:00",
    "2101-01-01T00:00",
    "20280-01-01T00:00",
    "2028-13-01T10:00",
    "",
  ])("%j → NaN", (value) => {
    expect(parseWarsawInput(value)).toBeNaN();
  });
});

describe("formatWrittenAt", () => {
  const day = "2028-06-17";

  it("w dniu wydarzenia sama godzina, także tuż po i tuż przed północą", () => {
    expect(formatWrittenAt(Date.UTC(2028, 5, 16, 22, 0), day)).toBe("00:00");
    expect(formatWrittenAt(Date.UTC(2028, 5, 17, 21, 59), day)).toBe("23:59");
  });

  it("w inny dzień (czasu polskiego) albo bez daty wydarzenia data i godzina", () => {
    // 17.06 23:59 i 18.06 00:00 czasu polskiego względem sąsiednich dni.
    for (const [time, eventDate] of [
      [Date.UTC(2028, 5, 16, 21, 59), day],
      [Date.UTC(2028, 5, 17, 22, 0), day],
      [Date.UTC(2028, 5, 17, 19, 0), null],
    ] as const) {
      expect(formatWrittenAt(time, eventDate)).toBe(formatDateTime(time));
    }
  });
});
