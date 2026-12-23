import { describe, expect, it } from "vitest";
import { expectRejectedField } from "../../helpers/schema";
import {
  checkWishBody,
  createWishSchema,
  updateWishSchema,
} from "@/lib/validation/wishes";

const guestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const valid = {
  guestId,
  guestName: "Ania",
  body: "Sto lat!",
  withAttachment: false,
};

describe("createWishSchema", () => {
  it("przycina podpis i treść", () => {
    expect(
      createWishSchema.parse({
        ...valid,
        guestName: "  Ania ",
        body: "  Sto lat!  ",
      }),
    ).toEqual(valid);
  });

  it.each([
    [{ guestName: " " }, "guestName"],
    [{ guestName: "x".repeat(61) }, "guestName"],
    [{ body: "   " }, "body"],
    [{ body: "x".repeat(2001) }, "body"],
    [{ guestId: "nie-uuid" }, "guestId"],
  ])("odrzuca %j (pole %s)", (override, field) => {
    expectRejectedField(createWishSchema, { ...valid, ...override }, field);
  });

  it("akceptuje dokładnie 2000 znaków (limit wydarzenia sprawdza serwer)", () => {
    expect(
      createWishSchema.safeParse({ ...valid, body: "x".repeat(2000) }).success,
    ).toBe(true);
  });
});

describe("updateWishSchema", () => {
  it("wymaga niepustej treści", () => {
    expect(updateWishSchema.safeParse({ guestId, body: "" }).success).toBe(
      false,
    );
    expect(updateWishSchema.safeParse({ guestId, body: "Nowe" }).success).toBe(
      true,
    );
  });
});

describe("checkWishBody", () => {
  it("mierzy treść bez spacji na brzegach", () => {
    expect(checkWishBody(`  ${"x".repeat(100)}  `, 100)).toBeNull();
    expect(checkWishBody("x".repeat(101), 100)).toBe(
      "Wpis może mieć maksymalnie 100 znaków (teraz: 101).",
    );
  });
});
