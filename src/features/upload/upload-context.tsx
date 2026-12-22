"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { checkMediaFile, resolveMime } from "@/lib/validation/media";
import { isPending, UploadQueue, type UploadItem } from "./queue";
import { createUploadProcessor, type UploadPayload } from "./transport";

type UploadsValue = {
  items: readonly UploadItem<UploadPayload>[];
  uploadOpen: boolean;
  addFiles(files: Iterable<File>, options?: { wishId?: string }): void;
  retry(id: string): void;
  remove(id: string): void;
};

const UploadsContext = createContext<UploadsValue | null>(null);
const EMPTY: readonly UploadItem<UploadPayload>[] = [];

function createQueue(token: string, maxVideoSeconds: number) {
  return new UploadQueue<UploadPayload>({
    process: createUploadProcessor({ token, maxVideoSeconds }),
    isOnline: () => typeof navigator === "undefined" || navigator.onLine,
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
  });
}

/**
 * Kolejka wysyłek dla całego wydarzenia (w layoucie), więc wysyłanie trwa
 * także podczas przechodzenia między ekranami gościa.
 */
export function UploadProvider({
  token,
  maxVideoSeconds,
  uploadOpen,
  children,
}: {
  token: string;
  maxVideoSeconds: number;
  uploadOpen: boolean;
  children: React.ReactNode;
}) {
  const [queue] = useState(() => createQueue(token, maxVideoSeconds));
  const items = useSyncExternalStore(
    queue.subscribe,
    queue.getSnapshot,
    () => EMPTY,
  );
  const hasPending = items.some(isPending);

  useEffect(() => {
    const online = () => queue.setOnline(true);
    const offline = () => queue.setOnline(false);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, [queue]);

  // Ostrzeżenie przed zamknięciem karty, gdy pliki jeszcze się wysyłają.
  useEffect(() => {
    if (!hasPending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasPending]);

  const addFiles = useCallback(
    (files: Iterable<File>, options?: { wishId?: string }) => {
      queue.add(
        [...files].map((file) => {
          const mime = resolveMime(file);
          const problem = checkMediaFile(
            { mime, sizeBytes: file.size },
            { maxVideoSeconds },
          );
          return {
            name: file.name,
            sizeBytes: file.size,
            payload: { file, mime, wishId: options?.wishId },
            rejectMessage: problem?.message,
          };
        }),
      );
    },
    [queue, maxVideoSeconds],
  );

  const value = useMemo<UploadsValue>(
    () => ({
      items,
      uploadOpen,
      addFiles,
      retry: (id) => queue.retry(id),
      remove: (id) => {
        const thumbUrl = queue
          .getSnapshot()
          .find((item) => item.id === id)?.thumbUrl;
        queue.remove(id);
        if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      },
    }),
    [items, uploadOpen, addFiles, queue],
  );

  return (
    <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>
  );
}

export function useUploads(): UploadsValue {
  const value = useContext(UploadsContext);
  if (!value) throw new Error("useUploads wymaga <UploadProvider>.");
  return value;
}

export type UploadSummary = {
  total: number;
  done: number;
  pending: number;
  /** Pliki, których nie udało się wysłać mimo ponowień (do ręcznego „Ponów”). */
  failed: number;
  /** 0–100, średni postęp plików, które mają zostać wysłane. */
  percent: number;
};

export function summarizeUploads(items: readonly UploadItem[]): UploadSummary {
  const relevant = items.filter((item) => item.status !== "rejected");
  const done = relevant.filter((item) => item.status === "done").length;
  const progress = relevant.reduce(
    (sum, item) => sum + (item.status === "done" ? 1 : item.progress),
    0,
  );
  return {
    total: relevant.length,
    done,
    pending: items.filter(isPending).length,
    failed: items.filter((item) => item.status === "failed").length,
    percent: relevant.length
      ? Math.round((progress / relevant.length) * 100)
      : 0,
  };
}
