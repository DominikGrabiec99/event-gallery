/**
 * Trwałość kolejki: zapisuje niewysłane pliki w telefonie, nigdy nie opóźniając
 * ani nie psując wysyłki. Każdy błąd i zawieszenie magazynu kończy się tu
 * (praca z pamięci karty, jak bez magazynu).
 */
import { withTimeout } from "@/lib/async/timeout";
import { randomUuid } from "@/lib/utils/uuid";
import type { UploadRecord } from "@/lib/validation/upload-record";
import type { UploadItem } from "./queue";
import type { Deletions, StoredUploads, UploadStore } from "./store";
import type { UploadJournal, UploadPayload } from "./transport";

/** Limity czekania na magazyn (ms). */
const WAIT = { attempt: 2_000, metadata: 10_000, file: 60_000, list: 10_000 };

export type SaveState = "saving" | "saved" | "unsaved";

let sharedTabId: string | undefined;
/** Identyfikator karty; losowany przy pierwszym użyciu (nie na serwerze). */
function thisTab(): string {
  return (sharedTabId ??= randomUuid());
}

export type NewUpload = {
  record: Omit<UploadRecord, "file" | "interruptions">;
  file: File;
};

export type UploadVault = ReturnType<typeof createUploadVault>;

export function createUploadVault(
  store: UploadStore,
  /** Testy udają kilka kart i skracają czekanie. */
  { tabId = thisTab, waits = WAIT } = {},
) {
  let states: ReadonlyMap<string, SaveState> = new Map();
  const listeners = new Set<() => void>();
  /** Czekające na zapis zawartości. */
  const waiting = new Map<
    string,
    { file: File; first: boolean; meta: Promise<boolean> }
  >();
  /** Zapis się nie udał (np. brak miejsca): kolejna próba po zwolnieniu. */
  const refused = new Map<string, { file: File; first: boolean }>();
  /** Załączniki formularza także w pamięci, gdyby magazyn nie działał. */
  const held = new Map<string, File>();
  /** Opis pliku dodanego tutaj, którego nie udało się (jeszcze) zapisać. */
  const unwritten = new Set<string>();
  /** Nieudane odczyty z rzędu, także gdy magazyn ich nie przyjął. */
  const readFailures = new Map<string, number>();
  let writing = false;
  /** Magazyn nie odpowiada: kolejne próby nie czekają. */
  let hung = false;

  function setState(id: string, state: SaveState | undefined) {
    const next = new Map(states);
    if (state) next.set(id, state);
    else next.delete(id);
    states = next;
    for (const listener of listeners) listener();
  }

  /** Wynik operacji albo `fallback`, gdy magazyn zawiedzie lub milczy. */
  function attempt<T>(
    run: () => Promise<T>,
    fallback: T,
    ms: number,
  ): Promise<T> {
    const failed = Symbol();
    return withTimeout<T | typeof failed>(
      // `then`, żeby także błąd zgłoszony od razu nie wyszedł na zewnątrz.
      Promise.resolve()
        .then(run)
        .then(
          (value) => ((hung = false), value),
          () => fallback,
        ),
      ms,
      failed,
    ).then((result) =>
      result === failed ? ((hung = true), fallback) : result,
    );
  }

  /*
   * Operacje zlecamy magazynowi w kolejności wywołań (bez czekania na
   * poprzednie): transakcje IndexedDB wykonują się w kolejności utworzenia.
   */
  function patch(id: string, changes: Partial<UploadRecord>) {
    return attempt(
      () => store.update(id, (record) => ({ ...record, ...changes })),
      null,
      waits.metadata,
    );
  }

  function save(records: UploadRecord[]): Promise<boolean> {
    return attempt(
      () => store.put(records).then(() => true),
      false,
      waits.metadata,
    );
  }

  /** Następny do zapisu: najpierw załącznik wpisu, potem od najmniejszych. */
  function nextFile() {
    let best: [string, NonNullable<ReturnType<typeof waiting.get>>] | undefined;
    for (const entry of waiting) {
      const [, candidate] = entry;
      const current = best?.[1];
      if (
        !current ||
        Number(candidate.first) - Number(current.first) > 0 ||
        (candidate.first === current.first &&
          candidate.file.size < current.file.size)
      ) {
        best = entry;
      }
    }
    return best;
  }

  async function writeFiles(): Promise<void> {
    if (writing) return;
    writing = true;
    // Jedno przejście pętli zdarzeń: cała wybrana paczka trafia do kolejki.
    await Promise.resolve();
    for (let next = nextFile(); next; next = nextFile()) {
      const [id, entry] = next;
      const { file, first } = entry;
      // Bez metadanych zawartość byłaby bezużyteczna.
      const known = await entry.meta;
      const written =
        known &&
        waiting.has(id) &&
        (await attempt(
          () => store.putFile(id, file).then(() => true),
          false,
          waits.file,
        ));
      // W trakcie zapisu plik mógł dotrzeć albo zostać usunięty.
      if (!waiting.delete(id)) {
        if (written)
          void attempt(() => store.removeFile(id), undefined, waits.metadata);
        continue;
      }
      if (written) {
        void patch(id, { file: "stored" });
        setState(id, "saved");
      } else {
        if (known) refused.set(id, { file, first });
        setState(id, "unsaved");
      }
    }
    writing = false;
  }

  function writeLater(
    id: string,
    file: File,
    first: boolean,
    meta: Promise<boolean>,
  ) {
    refused.delete(id);
    waiting.set(id, { file, first, meta });
    if (!states.has(id)) setState(id, "saving");
    void writeFiles();
  }

  /** Zawartość nie jest już potrzebna (wysłana albo odrzucona). */
  function forgetFile(id: string) {
    waiting.delete(id);
    refused.delete(id);
    held.delete(id);
  }

  function remove(ids: string[], deletions?: Deletions): void {
    for (const id of ids) {
      forgetFile(id);
      setState(id, undefined);
    }
    void attempt(
      () => store.remove(ids, deletions),
      undefined,
      waits.metadata,
    ).then(() => {
      // Zwolniło się miejsce: jeszcze raz pliki, które się nie zmieściły.
      for (const [id, { file, first }] of refused) {
        refused.delete(id);
        writeLater(id, file, first, Promise.resolve(true));
      }
    });
  }

  /**
   * Plik należy do innej karty. Rekord ze starym właścicielem, który dodała ta
   * karta, ale nie zdołała nadpisać, nadal jest nasz.
   */
  function isForeign(record: UploadRecord): boolean {
    return record.owner !== tabId() && !unwritten.has(record.id);
  }

  const journal: UploadJournal = {
    async begin(id) {
      const me = tabId();
      const read = attempt<{
        record: Awaited<ReturnType<UploadStore["update"]>>;
      } | null>(
        () =>
          store
            .update(id, (record) =>
              record.owner === me
                ? { ...record, interruptions: record.interruptions + 1 }
                : null,
            )
            .then((record) => ({ record })),
        null,
        waits.attempt,
      );
      if (hung) return true;
      const result = await read;
      // Magazyn nie odpowiedział: wysyłamy, duplikaty wyklucza serwer.
      if (!result) return true;
      // Ślad po usunięciu: ktoś go wysłał albo usunął w innej karcie.
      if (result.record === "removed") return false;
      // Bez rekordu (nie zapisał się, wyczyszczony magazyn) plik jest nasz.
      return !result.record || !isForeign(result.record);
    },
    end: (id) => void patch(id, { interruptions: 0 }),
    progress(id, { mediaId, sent }) {
      // Zapis zawartości trwa dalej: do potwierdzenia serwer może jej
      // jeszcze zażądać.
      // Po rejestracji wiadomo, że plik dał się odczytać.
      readFailures.delete(id);
      void patch(id, { mediaId, sent, readFailures: undefined });
    },
    readCopy: (id) => {
      const file = held.get(id);
      if (file) return Promise.resolve(file);
      return attempt(() => store.getFile(id), null, waits.file);
    },
    async unreadable(id) {
      const found = await attempt(
        () =>
          store.update(id, (record) => ({
            ...record,
            readFailures: (record.readFailures ?? 0) + 1,
          })),
        null,
        waits.metadata,
      );
      const before =
        found && found !== "removed" ? (found.readFailures ?? 0) : 0;
      const count = Math.max(before, readFailures.get(id) ?? 0) + 1;
      readFailures.set(id, count);
      return count;
    },
  };

  /**
   * Metadane wszystkich od razu (jedna transakcja), zawartość po jednym.
   * Rozstrzyga się po zapisie metadanych (albo jego porażce).
   */
  function add(uploads: NewUpload[]): Promise<boolean> {
    if (uploads.length === 0) return Promise.resolve(true);
    const meta = save(
      uploads.map(({ record }) => ({
        ...record,
        // Załącznik formularza mógł się już zapisać.
        file: states.get(record.id) === "saved" ? "stored" : "pending",
        interruptions: 0,
      })),
    );
    for (const { record, file } of uploads) {
      held.delete(record.id);
      unwritten.add(record.id);
      if (states.get(record.id) === "saved") continue;
      writeLater(record.id, file, Boolean(record.wish), meta);
    }
    return meta.then((saved) => {
      for (const { record } of uploads) {
        if (saved) unwritten.delete(record.id);
        else setState(record.id, "unsaved");
      }
      return saved;
    });
  }

  /** Zawartość magazynu; null, gdy nie działa. */
  function list(): Promise<StoredUploads | null> {
    return attempt<StoredUploads | null>(() => store.list(), null, waits.list);
  }

  /**
   * Czy zawartość jest w telefonie. Sam plik rozstrzyga, nie znacznik: karta
   * mogła zginąć między zapisem pliku a jego oznaczeniem.
   */
  async function isStored(record: UploadRecord): Promise<boolean> {
    if (record.file !== "pending") return record.file === "stored";
    const file = await attempt(
      () => store.getFile(record.id),
      null,
      waits.metadata,
    );
    if (file) void patch(record.id, { file: "stored" });
    return file !== null;
  }

  return {
    /** Właściciel plików tej karty. */
    tabId,
    journal,
    add,
    list,
    remove,
    forgetDeletion(id: string): void {
      void attempt(() => store.forgetDeletion(id), undefined, waits.metadata);
    },
    isForeign,
    isStored,
    sweep(cutoff: number): void {
      void attempt(() => store.sweep(cutoff), undefined, waits.list);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getStates: () => states,

    /** Załącznik wybrany w formularzu, zanim wpis zostanie wysłany. */
    hold(upload: NewUpload): void {
      void add([upload]);
      held.set(upload.record.id, upload.file);
    },

    /** Załącznik formularza; `sending` = wpis już poszedł do kolejki. */
    async heldAttachment(
      id: string,
    ): Promise<{ sending: boolean; file: File | null }> {
      const record = (await list())?.records.find((entry) => entry.id === id);
      const sending = record !== undefined && record.state !== "form";
      // Formularz przechodzi do tej karty, także po innej, już zamkniętej.
      if (record?.state === "form") void patch(id, { owner: tabId() });
      const file = sending ? null : await journal.readCopy(id);
      if (file) {
        held.set(id, file);
        if (record) setState(id, "saved");
      }
      return { sending, file };
    },

    /** Atomowe przejęcie pliku od karty `from`. */
    async claim(id: string, from: string, token: string): Promise<boolean> {
      const me = tabId();
      const found = await attempt(
        () =>
          store.update(id, (record) =>
            record.owner === from ? { ...record, owner: me, token } : null,
          ),
        null,
        waits.metadata,
      );
      return found !== "removed" && found?.owner === from;
    },

    /** Plik odtworzony z telefonu. */
    adopt(id: string, stored: boolean): void {
      setState(id, stored ? "saved" : "unsaved");
    },

    markManual(id: string, message: string): void {
      void patch(id, { state: "manual", message });
    },

    /** Gość nacisnął „Ponów”. */
    retry(id: string): void {
      readFailures.delete(id);
      void patch(id, {
        readFailures: undefined,
        state: "waiting",
        interruptions: 0,
        limit: undefined,
      });
    },

    /** Kolejka rozliczyła plik. */
    settle(item: UploadItem<UploadPayload>): void {
      if (item.status === "done") return remove([item.id]);
      // Cudzego rekordu (plik mógł jeszcze przetrwać w innej karcie) nie ruszamy.
      if (item.payload.unclaimed) return;
      if (item.limit) {
        // Zawartość zostaje: po podniesieniu limitu można ponowić.
        void patch(item.id, {
          state: "rejected",
          message: item.message,
          limit: item.limit,
        });
      } else if (item.status === "rejected") {
        forgetFile(item.id);
        void patch(item.id, {
          state: "rejected",
          message: item.message,
          file: "none",
        });
        void attempt(
          () => store.removeFile(item.id),
          undefined,
          waits.metadata,
        );
      } else if (item.manual) {
        void patch(item.id, { state: "manual", message: item.message });
      }
    },
  };
}
