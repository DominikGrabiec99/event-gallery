/** Cennik przechowywania w R2 (egress jest darmowy). */
export const R2_PRICING = {
  freeGb: 10,
  usdPerGbMonth: 0.015,
  bytesPerGb: 1_000_000_000,
} as const;

/** Szacowany miesięczny koszt samego przechowywania, w USD. */
export function estimateR2MonthlyCost(bytes: number): number {
  const billedGb = Math.max(
    0,
    bytes / R2_PRICING.bytesPerGb - R2_PRICING.freeGb,
  );
  return billedGb * R2_PRICING.usdPerGbMonth;
}
