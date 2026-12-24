export type UploadTarget = {
  url: string;
  headers: Record<string, string>;
};

export type UploadOptions = {
  mime: string;
  sizeBytes: number;
};

export type DownloadOptions = {
  /** Nazwa pliku przy pobieraniu (Content-Disposition: attachment). */
  filename?: string;
  /** Czas ważności linku w sekundach (używany przez adapter R2). */
  expiresIn?: number;
};

/**
 * Jedyny sposób dostępu do plików w aplikacji.
 * Implementacje: LocalStorageAdapter (dev/test), R2PresignedStorageAdapter (Faza 8).
 */
export interface StorageAdapter {
  createUploadTarget(key: string, opts: UploadOptions): Promise<UploadTarget>;
  createDownloadUrl(key: string, opts?: DownloadOptions): Promise<string>;
  head(key: string): Promise<{ sizeBytes: number } | null>;
  delete(keys: string[]): Promise<void>;
  /** Najwyżej `limit` kluczy zaczynających się od niepustego `prefix`. */
  listKeys(prefix: string, limit: number): Promise<string[]>;
}

/** Minimalny podzbiór API bindingu R2, z którego korzysta lokalny storage. */
export interface StorageBucket {
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  createMultipartUpload(
    key: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<{
    uploadPart(
      partNumber: number,
      value: ArrayBuffer,
    ): Promise<{ partNumber: number; etag: string }>;
    complete(parts: { partNumber: number; etag: string }[]): Promise<unknown>;
    abort(): Promise<void>;
  }>;
  get(key: string): Promise<{
    body: ReadableStream;
    size: number;
    httpMetadata?: { contentType?: string };
  } | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options: {
    prefix: string;
    limit: number;
  }): Promise<{ objects: { key: string }[]; truncated: boolean }>;
}
