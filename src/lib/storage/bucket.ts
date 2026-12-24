import type { StorageBucket } from "./types";

/** Zamienia klucz na ścieżkę URL, kodując każdy segment osobno. */
export function keyToPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

/** Operacje po stronie serwera: oba adaptery wykonują je przez binding R2. */
export class BucketStorage {
  constructor(protected readonly bucket: StorageBucket) {}

  async head(key: string): Promise<{ sizeBytes: number } | null> {
    const object = await this.bucket.head(key);
    return object ? { sizeBytes: object.size } : null;
  }

  async delete(keys: string[]): Promise<void> {
    if (keys.length > 0) {
      await this.bucket.delete(keys);
    }
  }

  async listKeys(prefix: string, limit: number): Promise<string[]> {
    if (!prefix) throw new Error("listKeys: pusty prefiks");
    const { objects, truncated } = await this.bucket.list({ prefix, limit });
    const keys = objects.map((object) => object.key);
    // Wynik służy do usuwania: ani cudzy klucz, ani „pusto” na niby.
    if (
      keys.some((key) => !key.startsWith(prefix)) ||
      (truncated && keys.length === 0)
    ) {
      throw new Error("listKeys: niespójna odpowiedź storage");
    }
    return keys;
  }
}
