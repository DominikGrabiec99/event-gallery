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

  async createMultipartUpload(
    key: string,
    options?: { httpMetadata?: { contentType?: string } },
  ) {
    const received = new Map<number, ArrayBuffer>();
    return {
      abort: async () => received.clear(),
      uploadPart: async (partNumber: number, value: ArrayBuffer) => {
        received.set(partNumber, value);
        return { partNumber, etag: String(partNumber) };
      },
      complete: async (parts: { partNumber: number }[]) => {
        const data = new Blob(
          parts.map((part) => received.get(part.partNumber)!),
        );
        return this.put(key, await data.arrayBuffer(), options);
      },
    };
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

  async list({ prefix, limit }: { prefix: string; limit: number }) {
    const keys = [...this.objects.keys()]
      .filter((key) => key.startsWith(prefix))
      .sort();
    return {
      objects: keys.slice(0, limit).map((key) => ({ key })),
      truncated: keys.length > limit,
    };
  }
}
