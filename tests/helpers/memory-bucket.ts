import type { StorageBucket } from "@/lib/storage/types";

type StoredObject = { data: ArrayBuffer; contentType?: string };

/** Bucket w pamięci, zgodny z interfejsem StorageBucket — do testów jednostkowych. */
export class MemoryBucket implements StorageBucket {
  readonly objects = new Map<string, StoredObject>();

  async put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ) {
    this.objects.set(key, {
      data: value,
      contentType: options?.httpMetadata?.contentType,
    });
    return null;
  }

  async get(key: string) {
    const object = this.objects.get(key);
    if (!object) return null;
    return {
      body: new Blob([object.data]).stream(),
      size: object.data.byteLength,
      httpMetadata: { contentType: object.contentType },
    };
  }

  async head(key: string) {
    const object = this.objects.get(key);
    return object ? { size: object.data.byteLength } : null;
  }

  async delete(keys: string | string[]) {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      this.objects.delete(key);
    }
  }
}
