/** Wspólny kontrakt obu adapterów storage. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { R2PresignedStorageAdapter } from "@/lib/storage/r2";
import type { StorageAdapter } from "@/lib/storage/types";
import { MemoryBucket } from "../../helpers/memory-bucket";

const R2_CONFIG = {
  endpoint: "https://account.eu.r2.cloudflarestorage.com",
  bucketName: "bucket",
  accessKeyId: "key",
  secretAccessKey: "secret",
};

const adapters: [string, (bucket: MemoryBucket) => StorageAdapter][] = [
  ["LocalStorageAdapter", (bucket) => new LocalStorageAdapter(bucket)],
  [
    "R2PresignedStorageAdapter",
    (bucket) => new R2PresignedStorageAdapter(bucket, R2_CONFIG),
  ],
];

describe.each(adapters)("%s: kontrakt", (_name, create) => {
  let bucket: MemoryBucket;
  let storage: StorageAdapter;

  beforeEach(() => {
    bucket = new MemoryBucket();
    storage = create(bucket);
  });

  it("adres wysyłki: ścieżka klucza, do przeglądarki tylko content-type", async () => {
    const target = await storage.createUploadTarget(
      "events/e1/originals/m1.jpg",
      { mime: "image/jpeg", sizeBytes: 1024 },
    );
    expect(new URL(target.url, "http://app").pathname).toMatch(
      /\/events\/e1\/originals\/m1\.jpg$/,
    );
    expect(target.headers).toEqual({ "content-type": "image/jpeg" });
  });

  it("adres pobierania koduje segmenty klucza i nazwę bez „+”", async () => {
    const url = await storage.createDownloadUrl("events/e1/a b.jpg", {
      filename: "Wesele zdjęcie + tort.jpg",
    });
    expect(url).toContain("/events/e1/a%20b.jpg?");
    expect(url).not.toContain("+");
    expect(
      [...new URL(url, "http://app").searchParams.values()].join(),
    ).toMatch(/tort\.jpg/);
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

  it("listKeys zwraca tylko klucze z prefiksem, najwyżej tyle, ile limit", async () => {
    for (const key of ["events/a/1", "events/a/2", "events/ab/1", "inne"]) {
      await bucket.put(key, new ArrayBuffer(1));
    }
    await expect(storage.listKeys("events/a/", 10)).resolves.toEqual([
      "events/a/1",
      "events/a/2",
    ]);
    await expect(storage.listKeys("events/a/", 1)).resolves.toEqual([
      "events/a/1",
    ]);
  });

  it("listKeys odrzuca pusty prefiks i niespójną odpowiedź bucketu", async () => {
    await expect(storage.listKeys("", 10)).rejects.toThrow("pusty prefiks");
    const list = vi.spyOn(bucket, "list");
    list.mockResolvedValueOnce({
      objects: [{ key: "events/b/1" }],
      truncated: false,
    });
    await expect(storage.listKeys("events/a/", 10)).rejects.toThrow();
    list.mockResolvedValueOnce({ objects: [], truncated: true });
    await expect(storage.listKeys("events/a/", 10)).rejects.toThrow();
  });
});
