import { describe, expect, it } from "vitest";
import { storageKeySchema } from "@/lib/validation/storage";

describe("storageKeySchema", () => {
  it.each([
    "events/e1/originals/m1.jpg",
    "events/e1/thumbs/m1.webp",
    "health-check",
  ])("akceptuje %s", (key) => {
    expect(storageKeySchema.safeParse(key).success).toBe(true);
  });

  it.each([
    "",
    "/events/e1.jpg",
    "events/../secret",
    "events/e1/plik ze spacją.jpg",
    "events/e1/<script>.jpg",
  ])("odrzuca %j", (key) => {
    expect(storageKeySchema.safeParse(key).success).toBe(false);
  });
});
