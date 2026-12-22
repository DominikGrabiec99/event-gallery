import { describe, expect, it } from "vitest";
import {
  downloadFilename,
  ensureUniqueFilenames,
  zipArchiveName,
} from "@/features/download/filename";

// 17 czerwca 2028, 21:14:05 czasu polskiego (lato: UTC+2).
const publishedAt = Date.UTC(2028, 5, 17, 19, 14, 5);
const file = { id: "1a2b3c4d-0000", publishedAt, extension: "jpg" };

describe("downloadFilename", () => {
  it("składa datę, autora i skrót id", () => {
    expect(downloadFilename({ ...file, authorName: "Ciocia Zośka" })).toBe(
      "2028-06-17_21-14-05_ciocia-zoska_1a2b3c4d.jpg",
    );
  });

  it("pomija autora, którego nie ma albo nie da się zapisać", () => {
    for (const authorName of [null, "🎉"]) {
      expect(downloadFilename({ ...file, authorName })).toBe(
        "2028-06-17_21-14-05_1a2b3c4d.jpg",
      );
    }
  });

  it("skraca autora do 24 znaków", () => {
    expect(downloadFilename({ ...file, authorName: "a".repeat(60) })).toContain(
      `_${"a".repeat(24)}_`,
    );
  });
});

describe("ensureUniqueFilenames", () => {
  it("numeruje powtórzenia przed rozszerzeniem", () => {
    const names = ["a.jpg", "a.jpg", "a-2.jpg", "a.jpg", "b"].map(
      (filename) => ({ filename }),
    );
    expect(ensureUniqueFilenames(names).map((item) => item.filename)).toEqual([
      "a.jpg",
      "a-2.jpg",
      "a-2-2.jpg",
      "a-3.jpg",
      "b",
    ]);
  });
});

describe("zipArchiveName", () => {
  it("dodaje datę i numer części", () => {
    expect(zipArchiveName("wesele", publishedAt)).toBe("wesele_2028-06-17.zip");
    expect(zipArchiveName("wesele", publishedAt, { part: 2 })).toBe(
      "wesele_2028-06-17_cz2.zip",
    );
    expect(zipArchiveName("wesele", publishedAt, { missing: true })).toBe(
      "wesele_2028-06-17_brakujace.zip",
    );
  });
});
