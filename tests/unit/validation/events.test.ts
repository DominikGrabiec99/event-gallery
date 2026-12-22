import { describe, expect, it } from "vitest";
import { createEventSchema } from "@/lib/validation/events";

const valid = {
  name: "Wesele Ani",
  type: "wedding",
  eventDate: "2028-06-17",
  intent: "active",
};

describe("createEventSchema", () => {
  it("akceptuje poprawne dane i przycina nazwę", () => {
    const result = createEventSchema.parse({
      ...valid,
      name: "  Wesele Ani  ",
    });
    expect(result).toEqual({ ...valid, name: "Wesele Ani" });
  });

  it("traktuje pustą datę jako brak daty", () => {
    expect(
      createEventSchema.parse({ ...valid, eventDate: "" }).eventDate,
    ).toBeUndefined();
  });

  it.each([
    [{ name: "A" }, "name"],
    [{ name: "x".repeat(81) }, "name"],
    [{ type: "party" }, "type"],
    [{ eventDate: "17.06.2028" }, "eventDate"],
    [{ intent: "closed" }, "intent"],
  ])("odrzuca %j (pole %s)", (override, field) => {
    const result = createEventSchema.safeParse({ ...valid, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it("zwraca polski komunikat dla zbyt krótkiej nazwy", () => {
    const result = createEventSchema.safeParse({ ...valid, name: "A" });
    expect(result.error?.issues[0]?.message).toBe(
      "Nazwa musi mieć co najmniej 2 znaki.",
    );
  });
});
