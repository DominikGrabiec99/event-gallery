import { expect } from "vitest";
import type { z } from "zod";

/** Sprawdza, że schemat odrzuca dane, a pierwszy błąd dotyczy wskazanego pola. */
export function expectRejectedField(
  schema: z.ZodType,
  input: unknown,
  field: string,
) {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.path).toEqual([field]);
}
