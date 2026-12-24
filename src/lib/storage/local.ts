import type {
  DownloadOptions,
  StorageAdapter,
  StorageBucket,
  UploadOptions,
  UploadTarget,
} from "./types";

const DEV_STORAGE_BASE_PATH = "/api/dev-storage";

/** Zamienia klucz na ścieżkę URL, kodując każdy segment osobno. */
function keyToPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

/**
 * Storage dla developmentu i testów: pliki trafiają do lokalnego (emulowanego)
 * bindingu R2 przez endpointy /api/dev-storage/*.
 */
export class LocalStorageAdapter implements StorageAdapter {
  constructor(
    private readonly bucket: StorageBucket,
    private readonly basePath: string = DEV_STORAGE_BASE_PATH,
  ) {}

  async createUploadTarget(
    key: string,
    opts: UploadOptions,
  ): Promise<UploadTarget> {
    return {
      url: `${this.basePath}/${keyToPath(key)}`,
      headers: { "content-type": opts.mime },
    };
  }

  async createDownloadUrl(
    key: string,
    opts?: DownloadOptions,
  ): Promise<string> {
    const url = `${this.basePath}/${keyToPath(key)}`;
    return opts?.filename
      ? `${url}?download=${encodeURIComponent(opts.filename)}`
      : url;
  }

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
