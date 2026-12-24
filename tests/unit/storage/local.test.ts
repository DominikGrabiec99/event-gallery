import { describe, expect, it } from "vitest";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { MemoryBucket } from "../../helpers/memory-bucket";

describe("LocalStorageAdapter", () => {
  const storage = new LocalStorageAdapter(new MemoryBucket());

  it("wskazuje na endpointy /api/dev-storage", async () => {
    const target = await storage.createUploadTarget(
      "events/e1/originals/m1.jpg",
      { mime: "image/jpeg", sizeBytes: 1024 },
    );
    expect(target.url).toBe("/api/dev-storage/events/e1/originals/m1.jpg");
  });

  it("dodaje nazwę pliku do URL pobierania", async () => {
    const url = await storage.createDownloadUrl("events/e1/m1.jpg", {
      filename: "Wesele zdjęcie.jpg",
    });
    expect(url).toBe(
      "/api/dev-storage/events/e1/m1.jpg?download=Wesele%20zdj%C4%99cie.jpg",
    );
  });
});
