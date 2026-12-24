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
import { useVisibleInterval } from "@/lib/hooks/use-visible-interval";
import { fetchGuestLimits } from "@/features/events/api-client";
import { finishWishDraft } from "@/features/wishes/drafts";
import { getGuestId, getGuestName } from "@/lib/guest/identity";
import { randomUuid } from "@/lib/utils/uuid";
import type { GuestLimits } from "@/lib/validation/limits";
import { checkMediaFile, resolveMime } from "@/lib/validation/media";
import type { UploadRecord } from "@/lib/validation/upload-record";
import { createServerDeletions } from "./deletions";
import { createLimitsStore, type LimitsStore } from "./limits-store";
import { isPending, isUnsent, UploadQueue, type UploadItem } from "./queue";
import {
  createUploadRestorer,
  NOTHING_RESTORED,
  type RestoreState,
} from "./restore";
import { createIdbUploadStore } from "./store";
import { createUploadProcessor, type UploadPayload } from "./transport";
import { createUploadVault, type SaveState, type UploadVault } from "./vault";

/** Jak często sprawdzać, czy karta z naszymi plikami jeszcze żyje. */
const ELSEWHERE_CHECK_MS = 10_000;

type AddOptions = {
  /** Załącznik wpisu w księdze gości. */
  wish?: UploadRecord["wish"];
  /** Identyfikator z `holdAttachment` (jeden plik). */
  id?: string;
};

type UploadsValue = {
  eventId: string;
  items: readonly UploadItem<UploadPayload>[];
  uploadOpen: boolean;
  /** Aktualne limity wydarzenia. */
  limits: GuestLimits;
  /** Pobiera limity z serwera; błąd zostawia dotychczasowe. */
  refreshLimits: LimitsStore["refresh"];
  /** Sprawdza według limitów, a przed odmową pobiera świeże. */
  checkLimits: LimitsStore["check"];
  /** Które pliki są już zapisane w telefonie. */
  saveStates: ReadonlyMap<string, SaveState>;
  restored: RestoreState;
  /**
   * true, gdy pliki są opisane w telefonie jako wysyłane albo nie ma tam
   * niczego, z czego dałoby się je odzyskać (formularz można wyczyścić).
   */
  addFiles(files: Iterable<File>, options?: AddOptions): Promise<boolean>;
  retry(id: string): void;
  /**
   * Gość rezygnuje z pliku: znika z kolejki, z telefonu i (jeśli mógł już
   * dotrzeć) z serwera; trwającą wysyłkę przerywa.
   */
  remove(id: string): void;
  /** Jak `remove`, ale bez decyzji gościa: serwera nie rusza. */
  discard(id: string): void;
  /** Po podaniu hasła (albo „Ponów”): wznawia wstrzymane pliki. */
  unlock(): void;
  /** Jak `unlock`, ale nic nie robi, gdy kolejka nie czeka na hasło. */
  resume(): void;
  /** Zapisuje załącznik niewysłanego wpisu; zwraca jego identyfikator. */
  holdAttachment(file: File): string;
  heldAttachment: UploadVault["heldAttachment"];
};

const UploadsContext = createContext<UploadsValue | null>(null);
const EMPTY: readonly UploadItem<UploadPayload>[] = [];
const NO_STATES: ReadonlyMap<string, SaveState> = new Map();

/** Kolejka, trwałość i limity, z których procesor czyta przy każdym pliku. */
function createUploads(
  token: string,
  eventId: string,
  initialLimits: GuestLimits,
  server: { open: boolean; uploadOpen: boolean },
) {
  const limitsStore = createLimitsStore(initialLimits, () =>
    fetchGuestLimits(token),
  );
  const vault = createUploadVault(createIdbUploadStore());
  const queue = new UploadQueue<UploadPayload>({
    process: createUploadProcessor({
      token,
      limits: limitsStore,
      journal: vault.journal,
    }),
    isOnline: () => typeof navigator === "undefined" || navigator.onLine,
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
    canFinish: (item) => Boolean(item.payload.mediaId),
    onSettled: (item) => {
      const done = item.status === "done";
      // Przed usunięciem rekordu: formularz nie może wrócić po tym pliku.
      if (done && item.payload.wish) finishWishDraft(eventId, item.id);
      vault.settle(item);
      if (done) restorer.announceChange();
    },
  });
  const restorer = createUploadRestorer({
    eventId,
    token,
    queue,
    vault,
    canSend: () => server.open && server.uploadOpen,
  });
  const deletions = createServerDeletions({ eventId, token, vault });
  return { queue, limitsStore, vault, restorer, server, deletions };
}

/**
 * Kolejka wysyłek dla całego wydarzenia (w layoucie), więc wysyłanie trwa
 * także podczas przechodzenia między ekranami gościa. Niewysłane pliki czekają
 * w telefonie i wracają po przeładowaniu strony.
 */
export function UploadProvider({
  token,
  eventId,
  limits: serverLimits,
  open,
  uploadOpen,
  children,
}: {
  token: string;
  eventId: string;
  limits: GuestLimits;
  /** Serwer pokazał wydarzenie (nie ekran hasła). */
  open: boolean;
  uploadOpen: boolean;
  children: React.ReactNode;
}) {
  const [{ queue, limitsStore, vault, restorer, server, deletions }] = useState(
    () => createUploads(token, eventId, serverLimits, { open, uploadOpen }),
  );
  // Przed startem przejmowania plików (kolejność efektów).
  useEffect(() => {
    Object.assign(server, { open, uploadOpen });
  }, [server, open, uploadOpen]);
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
  const saveStates = useSyncExternalStore(
    vault.subscribe,
    vault.getStates,
    () => NO_STATES,
  );
  const restored = useSyncExternalStore(
    restorer.subscribe,
    restorer.getState,
    () => NOTHING_RESTORED,
  );
  const hasUnsent = items.some(isUnsent);
  const waitsForPassword = items.some((item) => item.status === "locked");
  const router = useRouter();
  const unlock = useCallback(() => queue.unlock(), [queue]);
  const resume = useCallback(() => queue.resume(), [queue]);

  // Serwer odpowiedział 401: odświeżamy widok, żeby pokazał ekran hasła. Na
  // ekranie hasła nie, bo odtworzona kolejka odświeżałaby go bez końca.
  useEffect(() => {
    if (waitsForPassword && open) router.refresh();
  }, [waitsForPassword, open, router]);

  useEffect(() => {
    if (uploadOpen) queue.reopen();
  }, [uploadOpen, queue]);

  useEffect(() => restorer.start(), [restorer]);

  // Zaległe usunięcia: przy wejściu (także po podaniu hasła).
  useEffect(() => {
    if (open) void deletions.flush();
  }, [open, deletions]);

  useEffect(() => {
    const online = () => {
      queue.setOnline(true);
      void deletions.flush();
    };
    const offline = () => queue.setOnline(false);
    const returned = () => {
      if (document.visibilityState !== "visible") return;
      void restorer.resume();
      void deletions.flush();
    };
    // Zwykłe wyjście (przeładowanie, zamknięcie) to nie ubicie karty.
    const leaving = () => {
      for (const item of queue.getSnapshot()) {
        if (isPending(item)) vault.journal.end(item.id);
      }
      restorer.announceLeaving();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", returned);
    document.addEventListener("visibilitychange", returned);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", returned);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [queue, vault, restorer, deletions]);

  useVisibleInterval(() => {
    const unsure =
      restorer.getState().elsewhere > 0 ||
      queue.getSnapshot().some((item) => item.payload.unclaimed);
    if (unsure) void restorer.scan();
  }, ELSEWHERE_CHECK_MS);

  // Ostrzeżenie przed zamknięciem karty, gdy są niewysłane pliki.
  useBeforeUnloadWarning(hasUnsent);

  /** Opis pliku do zapisania w telefonie. */
  const describe = useCallback(
    (
      file: File,
      id: string,
      state: "form" | "waiting",
      wish?: UploadRecord["wish"],
    ) => {
      const mime = resolveMime(file);
      const record = mime && {
        id,
        eventId,
        token,
        owner: vault.tabId(),
        guestId: getGuestId(),
        guestName: getGuestName(),
        name: file.name,
        mime,
        sizeBytes: file.size,
        lastModified: file.lastModified,
        createdAt: Date.now(),
        state,
        wish,
      };
      return { mime, record };
    },
    [eventId, token, vault],
  );

  /** Załącznik, który już jest w kolejce, to wpis wysłany wcześniej. */
  const heldAttachment = useCallback<UploadVault["heldAttachment"]>(
    async (id) =>
      queue.getSnapshot().some((item) => item.id === id)
        ? { sending: true, file: null }
        : vault.heldAttachment(id),
    [queue, vault],
  );

  const addFiles = useCallback(
    (files: Iterable<File>, options?: AddOptions) => {
      const picked = [...files].map((file) => {
        const id = options?.id ?? randomUuid();
        return { file, id, ...describe(file, id, "waiting", options?.wish) };
      });
      // Zapis przed kolejką, żeby każda zmiana trafiała w istniejący rekord.
      // Załącznik formularza zapisany już w telefonie da się stamtąd odzyskać.
      const kept =
        options?.id !== undefined &&
        vault.getStates().get(options.id) === "saved";
      const described = vault.add(
        picked.flatMap(({ file, record }) =>
          record ? [{ file, record }] : [],
        ),
      );
      queue.add(
        picked.map(({ file, id, mime }) => ({
          id,
          name: file.name,
          sizeBytes: file.size,
          payload: {
            file,
            mime,
            wish: options?.wish,
            guestId: getGuestId(),
            guestName: getGuestName(),
          },
          // Od razu odpada tylko zły format; limity sprawdza procesor,
          // który przed odmową może je pobrać na nowo.
          rejectMessage: mime
            ? undefined
            : checkMediaFile({ mime, sizeBytes: file.size }, limitsStore.get())
                ?.message,
        })),
      );
      return described.then((saved) => saved || !kept);
    },
    [queue, vault, limitsStore, describe],
  );

  /** Z kolejki (i z pamięci karty); zwraca usunięty plik. */
  const drop = useCallback(
    (id: string) => {
      const item = queue.getSnapshot().find((entry) => entry.id === id);
      queue.remove(id);
      if (item?.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      // Załącznik zdjęty z kolejki: formularz nie może po niego wracać.
      if (item?.payload.wish) finishWishDraft(eventId, id);
      return item;
    },
    [queue, eventId],
  );

  const value = useMemo<UploadsValue>(
    () => ({
      eventId,
      items,
      uploadOpen,
      limits,
      saveStates,
      restored,
      refreshLimits: limitsStore.refresh,
      checkLimits: limitsStore.check,
      addFiles,
      unlock,
      resume,
      retry: (id) => {
        vault.retry(id);
        queue.retry(id);
      },
      remove: (id) => {
        const item = drop(id);
        const { mediaId, guestId } = item?.payload ?? {};
        deletions.remove(
          id,
          item?.status !== "done" && mediaId && guestId
            ? { mediaId, guestId }
            : undefined,
        );
      },
      discard: (id) => {
        drop(id);
        vault.remove([id]);
      },
      holdAttachment: (file) => {
        const id = randomUuid();
        const { record } = describe(file, id, "form");
        if (record) vault.hold({ file, record });
        return id;
      },
      heldAttachment,
    }),
    [
      eventId,
      items,
      uploadOpen,
      limits,
      saveStates,
      restored,
      limitsStore,
      addFiles,
      heldAttachment,
      unlock,
      resume,
      queue,
      vault,
      describe,
      drop,
      deletions,
    ],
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
