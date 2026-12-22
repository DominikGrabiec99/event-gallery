import { describe, expect, it } from "vitest";
import { encodeCursor } from "@/lib/validation/feed";
import { galleryQuerySchema } from "@/lib/validation/gallery";

const guestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const mediaId = "0b8f3c1e-2a4d-4e6f-8a9b-1c2d3e4f5a6b";

describe("galleryQuerySchema", () => {
  it("domyślnie zwraca filtr „all”", () => {
    expect(galleryQuerySchema.parse({})).toEqual({ filter: "all" });
  });

  it("odczytuje kursor zapisany przez encodeCursor", () => {
    const cursor = encodeCursor({
      publishedAt: 1_765_000_000_000,
      id: mediaId,
    });
    expect(galleryQuerySchema.parse({ cursor }).cursor).toEqual({
      publishedAt: 1_765_000_000_000,
      id: mediaId,
    });
  });

  it("zamienia since z tekstu na liczbę", () => {
    expect(galleryQuerySchema.parse({ since: "1700000000000" }).since).toBe(
      1_700_000_000_000,
    );
  });

  it("filtr „mine” wymaga guestId", () => {
    expect(galleryQuerySchema.safeParse({ filter: "mine" }).success).toBe(
      false,
    );
    expect(
      galleryQuerySchema.safeParse({ filter: "mine", guestId }).success,
    ).toBe(true);
  });

  it.each([
    { filter: "photos" },
    { cursor: "abc" },
    { since: "-5" },
    { guestId: "x" },
  ])("odrzuca %j", (query) => {
    expect(galleryQuerySchema.safeParse(query).success).toBe(false);
  });
});
