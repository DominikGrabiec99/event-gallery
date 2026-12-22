import { describe, expect, it } from "vitest";
import { ApiClientError, errorMessage } from "@/lib/api/client";

describe("errorMessage", () => {
  it("bierze komunikat z błędu, a dla innych wartości fallback", () => {
    expect(errorMessage(new ApiClientError("Brak sieci.", 0), "x")).toBe(
      "Brak sieci.",
    );
    expect(errorMessage("tekst", "Fallback")).toBe("Fallback");
    expect(errorMessage(undefined, "Fallback")).toBe("Fallback");
  });
});
