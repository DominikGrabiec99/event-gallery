import { describe, expect, it } from "vitest";
import {
  accessRequestSchema,
  setPasswordSchema,
} from "@/lib/validation/password";
import { expectRejectedField } from "../../helpers/schema";

const id = "5d3c1f0e-8b7a-4c6d-9e2f-1a2b3c4d5e6f";

describe("schematy hasła", () => {
  it("normalizują tak samo przy ustawianiu i sprawdzaniu", () => {
    const password = "  zo\u0301łw-\uff11  ";
    expect(setPasswordSchema.parse({ id, password }).password).toBe("zółw-1");
    expect(accessRequestSchema.parse({ password }).password).toBe("zółw-1");
  });

  it("przy ustawianiu wymagają 6–100 znaków po przycięciu", () => {
    for (const password of ["abcde", "  abcde  ", "a".repeat(101)]) {
      expectRejectedField(setPasswordSchema, { id, password }, "password");
    }
    for (const password of ["abcdef", "a".repeat(100)]) {
      expect(setPasswordSchema.safeParse({ id, password }).success).toBe(true);
    }
  });

  it("gość nie może wysłać pustego ani za długiego hasła", () => {
    for (const password of ["", "   ", "a".repeat(101), "a".repeat(2000), 1]) {
      expectRejectedField(accessRequestSchema, { password }, "password");
    }
  });
});
