import { BucketStorage, keyToPath } from "./bucket";
import type {
  DownloadOptions,
  StorageAdapter,
  StorageBucket,
  UploadOptions,
  UploadTarget,
} from "./types";

const DEV_STORAGE_BASE_PATH = "/api/dev-storage";

/**
 * Storage dla developmentu i testów: pliki trafiają do lokalnego (emulowanego)
 * bindingu R2 przez endpointy /api/dev-storage/*.
 */
export class LocalStorageAdapter
  extends BucketStorage
  implements StorageAdapter
{
  constructor(
    bucket: StorageBucket,
    private readonly basePath: string = DEV_STORAGE_BASE_PATH,
  ) {
    super(bucket);
  }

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
}
