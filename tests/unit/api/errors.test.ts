import { describe, expect, it } from "vitest";
import { apiError } from "@/lib/api/errors";

describe("apiError", () => {
  it("zwraca status i treść w formacie błędu API", async () => {
    const response = apiError(400, "INVALID", "Błędne dane.", "name");

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "INVALID", message: "Błędne dane.", field: "name" },
    });
  });

  it("pomija pole field, gdy go nie podano", async () => {
    const response = apiError(404, "NOT_FOUND", "Brak.");
    await expect(response.json()).resolves.toEqual({
      error: { code: "NOT_FOUND", message: "Brak." },
    });
  });
});
