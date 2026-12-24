import { readStorageConfig } from "@/lib/cloudflare/config";
import { LocalStorageAdapter } from "./local";
import { R2PresignedStorageAdapter } from "./r2";
import type { StorageAdapter } from "./types";

/** Adapter według konfiguracji; błędna konfiguracja rzuca. */
export function createStorage(env: CloudflareEnv): StorageAdapter {
  const config = readStorageConfig(env);
  return config.driver === "local"
    ? new LocalStorageAdapter(env.MEDIA)
    : new R2PresignedStorageAdapter(env.MEDIA, config);
}
