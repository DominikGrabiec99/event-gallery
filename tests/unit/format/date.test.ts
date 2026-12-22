import { describe, expect, it } from "vitest";
import { formatEventDate } from "@/lib/format/date";

describe("formatEventDate", () => {
  it("formatuje datę po polsku, niezależnie od strefy czasowej", () => {
    expect(formatEventDate("2028-06-17")).toBe("17 czerwca 2028");
    expect(formatEventDate("2028-01-01")).toBe("1 stycznia 2028");
  });
});
