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
import { useRouter } from "next/navigation";
import { useBeforeUnloadWarning } from "@/lib/hooks/use-before-unload-warning";
import { fetchGuestLimits } from "@/features/events/api-client";
import type { GuestLimits } from "@/lib/validation/limits";
import { checkMediaFile, resolveMime } from "@/lib/validation/media";
import { createLimitsStore, type LimitsStore } from "./limits-store";
import { isPending, isUnsent, UploadQueue, type UploadItem } from "./queue";
import { createUploadProcessor, type UploadPayload } from "./transport";

type UploadsValue = {
  items: readonly UploadItem<UploadPayload>[];
  uploadOpen: boolean;
  /** Aktualne limity wydarzenia. */
  limits: GuestLimits;
  /** Pobiera limity z serwera; błąd zostawia dotychczasowe. */
  refreshLimits: LimitsStore["refresh"];
  /** Sprawdza według limitów, a przed odmową pobiera świeże. */
  checkLimits: LimitsStore["check"];
  addFiles(files: Iterable<File>, options?: { wishId?: string }): void;
  retry(id: string): void;
  remove(id: string): void;
  /** Po podaniu hasła (albo „Ponów”): wznawia pliki czekające na hasło. */
  unlock(): void;
  /** Jak `unlock`, ale nic nie robi, gdy kolejka nie czeka na hasło. */
  resume(): void;
};

const UploadsContext = createContext<UploadsValue | null>(null);
const EMPTY: readonly UploadItem<UploadPayload>[] = [];

/** Kolejka i limity, z których jej procesor czyta przy każdym pliku. */
function createUploads(token: string, initialLimits: GuestLimits) {
  const limitsStore = createLimitsStore(initialLimits, () =>
    fetchGuestLimits(token),
  );
  const queue = new UploadQueue<UploadPayload>({
    process: createUploadProcessor({ token, limits: limitsStore }),
    isOnline: () => typeof navigator === "undefined" || navigator.onLine,
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
  });
  return { queue, limitsStore };
}

/**
 * Kolejka wysyłek dla całego wydarzenia (w layoucie), więc wysyłanie trwa
 * także podczas przechodzenia między ekranami gościa.
 */
export function UploadProvider({
  token,
  limits: serverLimits,
  uploadOpen,
  children,
}: {
  token: string;
  limits: GuestLimits;
  uploadOpen: boolean;
  children: React.ReactNode;
}) {
  const [{ queue, limitsStore }] = useState(() =>
    createUploads(token, serverLimits),
  );
  // Nowe propsy = serwer wyrenderował layout ponownie.
  useEffect(() => limitsStore.set(serverLimits), [limitsStore, serverLimits]);
  const limits = useSyncExternalStore(
    limitsStore.subscribe,
    limitsStore.get,
    () => serverLimits,
  );
  const items = useSyncExternalStore(
    queue.subscribe,
    queue.getSnapshot,
    () => EMPTY,
  );
  const hasUnsent = items.some(isUnsent);
  const waitsForPassword = items.some((item) => item.status === "locked");
  const router = useRouter();
  const unlock = useCallback(() => queue.unlock(), [queue]);
  const resume = useCallback(() => queue.resume(), [queue]);

  // Serwer odpowiedział 401: odświeżamy widok, żeby pokazał ekran hasła.
  useEffect(() => {
    if (waitsForPassword) router.refresh();
  }, [waitsForPassword, router]);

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

  // Ostrzeżenie przed zamknięciem karty, gdy są niewysłane pliki.
  useBeforeUnloadWarning(hasUnsent);

  const addFiles = useCallback(
    (files: Iterable<File>, options?: { wishId?: string }) => {
      queue.add(
        [...files].map((file) => {
          const mime = resolveMime(file);
          // Od razu odpada tylko zły format; limity sprawdza procesor,
          // który przed odmową może je pobrać na nowo.
          const problem = mime
            ? null
            : checkMediaFile({ mime, sizeBytes: file.size }, limitsStore.get());
          return {
            name: file.name,
            sizeBytes: file.size,
            payload: { file, mime, wishId: options?.wishId },
            rejectMessage: problem?.message,
          };
        }),
      );
    },
    [queue, limitsStore],
  );

  const value = useMemo<UploadsValue>(
    () => ({
      items,
      uploadOpen,
      limits,
      refreshLimits: limitsStore.refresh,
      checkLimits: limitsStore.check,
      addFiles,
      unlock,
      resume,
      retry: (id) => queue.retry(id),
      remove: (id) => {
        const thumbUrl = queue
          .getSnapshot()
          .find((item) => item.id === id)?.thumbUrl;
        queue.remove(id);
        if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      },
    }),
    [items, uploadOpen, limits, limitsStore, addFiles, unlock, resume, queue],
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
