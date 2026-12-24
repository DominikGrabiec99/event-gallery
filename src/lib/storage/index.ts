import { ConfigError, readStorageConfig } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";
import { isLocalHost } from "@/lib/http/origin";
import { createStorage } from "./factory";
import type { StorageAdapter, StorageBucket } from "./types";

export function getStorageDriver() {
  return readStorageConfig(getEnv()).driver;
}

/**
 * Bucket do bezpośredniego użycia wyłącznie przez endpointy /api/dev-storage:
 * tylko lokalny sterownik (dozwolony jedynie przy `APP_ENV=local`) i adres
 * z tego komputera albo domowej sieci. W każdym innym przypadku null.
 */
export function getLocalBucket(host: string | null): StorageBucket | null {
  try {
    if (getStorageDriver() !== "local" || !isLocalHost(host)) return null;
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
  return getEnv().MEDIA;
}

export function getStorage(): StorageAdapter {
  return createStorage(getEnv());
}
