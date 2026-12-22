import { getEnv } from "@/lib/cloudflare/env";
import { LocalStorageAdapter } from "./local";
import type { StorageAdapter, StorageBucket } from "./types";

type StorageDriver = "local" | "r2";

export function getStorageDriver(): StorageDriver {
  const driver: string = getEnv().STORAGE_DRIVER;
  return driver === "r2" ? "r2" : "local";
}

/** Bucket do bezpośredniego użycia wyłącznie przez endpointy /api/dev-storage. */
export function getLocalBucket(): StorageBucket | null {
  return getStorageDriver() === "local" ? getEnv().MEDIA : null;
}

export function getStorage(): StorageAdapter {
  const driver = getStorageDriver();
  if (driver === "local") {
    return new LocalStorageAdapter(getEnv().MEDIA);
  }
  throw new Error(
    "STORAGE_DRIVER=r2 nie jest jeszcze obsługiwany (R2PresignedStorageAdapter powstaje w Fazie 8).",
  );
}
