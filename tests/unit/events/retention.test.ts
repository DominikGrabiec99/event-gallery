import { describe, expect, it } from "vitest";
import { expiredRetention, retentionEnd } from "@/features/events/retention";

describe("retentionEnd", () => {
  it.each([
    ["2028-06-17", 6, "2028-12-17"],
    ["2028-08-31", 6, "2029-02-28"],
    ["2027-08-31", 6, "2028-02-29"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2028-03-31", 1, "2028-04-30"],
    ["2028-10-15", 3, "2029-01-15"],
    ["2028-12-31", 36, "2031-12-31"],
  ])("%s + %i mies. = %s", (date, months, end) => {
    expect(retentionEnd(date, months)).toBe(end);
  });
});

describe("expiredRetention", () => {
  const event = { eventDate: "2028-06-17", retentionMonths: 6 };

  it("mija dopiero po ostatnim dniu, według czasu polskiego", () => {
    // 17.12.2028 23:30 w Polsce.
    expect(
      expiredRetention(event, Date.parse("2028-12-17T22:30:00Z")),
    ).toBeNull();
    // 18.12.2028 00:30 w Polsce (w UTC jeszcze 17.).
    expect(expiredRetention(event, Date.parse("2028-12-17T23:30:00Z"))).toBe(
      "2028-12-17",
    );
  });

  it("bez daty wydarzenia nie ma terminu", () => {
    expect(
      expiredRetention({ ...event, eventDate: null }, Date.parse("2099-01-01")),
    ).toBeNull();
  });
});
