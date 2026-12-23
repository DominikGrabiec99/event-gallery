import { describe, expect, it } from "vitest";
import { LIMIT_SECTIONS } from "@/features/events/components/limit-fields";
import { LIMIT_NAMES } from "@/lib/validation/limits";

describe("sekcje limitów w ustawieniach", () => {
  it("razem mają każdy limit dokładnie raz", () => {
    const names = LIMIT_SECTIONS.flatMap((section) => section.names);
    expect([...names].sort()).toEqual([...LIMIT_NAMES].sort());
  });
});
