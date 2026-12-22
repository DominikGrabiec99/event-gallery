import { describe, expect, it } from "vitest";
import { formatDuration, formatEventDate, formatTime } from "@/lib/format/date";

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
