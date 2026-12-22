import { describe, expect, it } from "vitest";
import { expectRejectedField } from "../../helpers/schema";
import { createWishSchema, updateWishSchema } from "@/lib/validation/wishes";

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
    [{ body: "x".repeat(1001) }, "body"],
    [{ guestId: "nie-uuid" }, "guestId"],
  ])("odrzuca %j (pole %s)", (override, field) => {
    expectRejectedField(createWishSchema, { ...valid, ...override }, field);
  });

  it("akceptuje dokładnie 1000 znaków", () => {
    expect(
      createWishSchema.safeParse({ ...valid, body: "x".repeat(1000) }).success,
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
