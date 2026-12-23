import { describe, expect, it } from "vitest";
import { estimateR2MonthlyCost } from "@/features/admin/cost";

describe("estimateR2MonthlyCost", () => {
  it("do 10 GB jest darmowe, powyżej 0,015 USD za GB", () => {
    expect(estimateR2MonthlyCost(0)).toBe(0);
    expect(estimateR2MonthlyCost(10e9)).toBe(0);
    expect(estimateR2MonthlyCost(110e9)).toBeCloseTo(1.5);
  });
});
