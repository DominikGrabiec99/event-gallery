import { describe, expect, it } from "vitest";
import {
  DOWNLOAD_MAX_IDS,
  downloadRequestSchema,
} from "@/lib/validation/download";
import { expectRejectedField } from "../../helpers/schema";

const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("downloadRequestSchema", () => {
  it("przyjmuje od 1 do 100 identyfikatorów", () => {
    const mediaIds = Array<string>(DOWNLOAD_MAX_IDS).fill(id);
    expect(downloadRequestSchema.safeParse({ mediaIds }).success).toBe(true);
  });

  it("odrzuca pustą i zbyt długą listę", () => {
    for (const mediaIds of [[], Array<string>(DOWNLOAD_MAX_IDS + 1).fill(id)]) {
      expectRejectedField(downloadRequestSchema, { mediaIds }, "mediaIds");
    }
  });

  it("odrzuca niepoprawne id", () => {
    expect(downloadRequestSchema.safeParse({ mediaIds: ["x"] }).success).toBe(
      false,
    );
  });
});
