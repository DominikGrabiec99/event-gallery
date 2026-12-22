import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { MemoryBucket } from "../../helpers/memory-bucket";

describe("LocalStorageAdapter", () => {
  let bucket: MemoryBucket;
  let storage: LocalStorageAdapter;

  beforeEach(() => {
    bucket = new MemoryBucket();
    storage = new LocalStorageAdapter(bucket);
  });

  it("zwraca lokalny URL uploadu z nagłówkiem content-type", async () => {
    const target = await storage.createUploadTarget(
      "events/e1/originals/m1.jpg",
      {
        mime: "image/jpeg",
        sizeBytes: 1024,
      },
    );

    expect(target).toEqual({
      url: "/api/dev-storage/events/e1/originals/m1.jpg",
      headers: { "content-type": "image/jpeg" },
    });
  });

  it("koduje segmenty klucza w URL", async () => {
    const url = await storage.createDownloadUrl("events/e1/a b.jpg");
    expect(url).toBe("/api/dev-storage/events/e1/a%20b.jpg");
  });

  it("dodaje nazwę pliku do URL pobierania", async () => {
    const url = await storage.createDownloadUrl("events/e1/m1.jpg", {
      filename: "Wesele zdjęcie.jpg",
    });
    expect(url).toBe(
      "/api/dev-storage/events/e1/m1.jpg?download=Wesele%20zdj%C4%99cie.jpg",
    );
  });

  it("head zwraca rozmiar istniejącego pliku albo null", async () => {
    await bucket.put("events/e1/m1.jpg", new ArrayBuffer(42));

    await expect(storage.head("events/e1/m1.jpg")).resolves.toEqual({
      sizeBytes: 42,
    });
    await expect(storage.head("events/e1/missing.jpg")).resolves.toBeNull();
  });

  it("delete usuwa wskazane pliki i ignoruje pustą listę", async () => {
    await bucket.put("a.jpg", new ArrayBuffer(1));
    await bucket.put("b.jpg", new ArrayBuffer(1));

    await storage.delete([]);
    await storage.delete(["a.jpg"]);

    expect([...bucket.objects.keys()]).toEqual(["b.jpg"]);
  });
});
