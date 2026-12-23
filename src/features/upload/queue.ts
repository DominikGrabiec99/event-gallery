/**
 * Kolejka wysyłek niezależna od Reacta i przeglądarki (testowalna z fałszywymi
 * timerami): max N równoległych wysyłek, ponowienia z narastającym odstępem,
 * wstrzymanie przy braku internetu, hasła, zamknięciu dodawania i zmianie
 * linku oraz wznowienie, gdy przeszkoda zniknie.
 */

export type UploadStatus =
  | "queued"
  | "preparing"
  | "uploading"
  | "retrying"
  | "offline"
  | "locked"
  | "closed"
  | "gone"
  | "done"
  | "failed"
  | "rejected";

export type UploadItem<T = unknown> = {
  id: string;
  name: string;
  sizeBytes: number;
  payload: T;
  status: UploadStatus;
  /** 0–1, znaczące w stanie „uploading”. */
  progress: number;
  /** Komunikat dla gościa przy „failed” i „rejected”. */
  message?: string;
  thumbUrl?: string;
  attempts: number;
  /** „failed”, którego nie wolno ponowić samemu po powrocie na stronę. */
  manual?: boolean;
  /** „rejected” przez limit wydarzenia: można ponowić po jego zmianie. */
  limit?: LimitRefusal;
};

export type LimitRefusal = { durationS?: number };

/** Przeszkoda, przez którą kolejka czeka zamiast odrzucać pliki. */
export type HoldReason = "password" | "closed" | "gone";

const HOLD_STATUS = {
  password: "locked",
  closed: "closed",
  gone: "gone",
} as const satisfies Record<HoldReason, UploadStatus>;

/** Błąd wysyłki; `retryable` = warto spróbować ponownie automatycznie. */
export class UploadError extends Error {
  /** Plik czeka, aż przeszkoda zniknie; nie zużywa prób. */
  readonly hold?: HoldReason;
  /** Ponowienie tylko na życzenie gościa. */
  readonly manual?: boolean;
  /** Plikiem zajmuje się już ktoś inny: znika z tej kolejki. */
  readonly dropped?: boolean;
  readonly limit?: LimitRefusal;

  constructor(
    message: string,
    readonly retryable: boolean,
    options: {
      hold?: HoldReason;
      manual?: boolean;
      dropped?: boolean;
      limit?: LimitRefusal;
    } = {},
  ) {
    super(message);
    this.name = "UploadError";
    Object.assign(this, options);
  }
}

export type ProcessContext = {
  onProgress(progress: number): void;
  setThumbUrl(url: string): void;
  /** Gość usunął plik w trakcie wysyłania. */
  signal: AbortSignal;
};

export type QueueDeps<T> = {
  process(item: UploadItem<T>, context: ProcessContext): Promise<void>;
  isOnline(): boolean;
  /** Planuje wywołanie; zwraca funkcję anulującą. */
  schedule(callback: () => void, delayMs: number): () => void;
  concurrency?: number;
  backoffMs?: readonly number[];
  /** Czy plik można dokończyć po zamknięciu dodawania (jest już w API). */
  canFinish?(item: UploadItem<T>): boolean;
  /** Plik wysłany, odrzucony albo nieudany po wszystkich próbach. */
  onSettled?(item: UploadItem<T>): void;
};

export type QueueEntry<T> = {
  /** Stały identyfikator; drugi wpis z tym samym jest pomijany. */
  id?: string;
  name: string;
  sizeBytes: number;
  payload: T;
  /** Plik odrzucony od razu (np. zły format). */
  rejectMessage?: string;
  /** Plik czekający na ręczne „Ponów”. */
  manualMessage?: string;
  limit?: LimitRefusal;
};

const DEFAULT_BACKOFF_MS = [1_000, 3_000, 10_000, 30_000] as const;
const ACTIVE: ReadonlySet<UploadStatus> = new Set(["preparing", "uploading"]);
const PENDING: ReadonlySet<UploadStatus> = new Set([
  "queued",
  "preparing",
  "uploading",
  "retrying",
  "offline",
  "locked",
  "closed",
  "gone",
]);

export function isPending(item: UploadItem): boolean {
  return PENDING.has(item.status);
}

/** Plik, który przepadnie po zamknięciu strony: w kolejce albo czeka na „Ponów”. */
export function isUnsent(item: UploadItem): boolean {
  return isPending(item) || item.status === "failed";
}

export const UPLOAD_FAILED_MESSAGE =
  "Nie udało się wysłać pliku. Spróbuj ponownie.";

export class UploadQueue<T> {
  private items: UploadItem<T>[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly timers = new Map<string, () => void>();
  private readonly running = new Map<string, AbortController>();
  private nextId = 0;
  /** Serwer odmawia: nie wysyłamy (poza `canFinish`) do `unlock()`. */
  private hold: HoldReason | null = null;
  /** Rośnie przy `unlock()`; odmowa z próby zaczętej wcześniej jest spóźniona. */
  private unlockEpoch = 0;
  private readonly concurrency: number;
  private readonly backoffMs: readonly number[];

  constructor(private readonly deps: QueueDeps<T>) {
    this.concurrency = deps.concurrency ?? 3;
    this.backoffMs = deps.backoffMs ?? DEFAULT_BACKOFF_MS;
  }

  getSnapshot = (): readonly UploadItem<T>[] => this.items;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  add(entries: QueueEntry<T>[]): void {
    const known = new Set(this.items.map((item) => item.id));
    const added = entries
      .filter((entry) => !entry.id || !known.has(entry.id))
      .map<UploadItem<T>>((entry) => ({
        id: entry.id ?? `upload-${++this.nextId}`,
        name: entry.name,
        sizeBytes: entry.sizeBytes,
        payload: entry.payload,
        status: entry.rejectMessage
          ? "rejected"
          : entry.manualMessage
            ? "failed"
            : "queued",
        message: entry.rejectMessage ?? entry.manualMessage,
        manual: Boolean(entry.manualMessage),
        limit: entry.limit,
        progress: 0,
        attempts: 0,
      }));
    this.items = [...this.items, ...added];
    this.emit();
    this.pump();
  }

  /** Serwer odmawia tej karcie: sama niczego nowego nie wyśle. */
  get isHeld(): boolean {
    return this.hold !== null;
  }

  /** Wraca do widoku z dostępem: działa tylko, gdy kolejka czeka na hasło. */
  resume(): void {
    if (this.hold === "password") this.unlock();
  }

  /** Dodawanie znów otwarte. */
  reopen(): void {
    if (this.hold === "closed") this.unlock();
  }

  /** Przeszkoda zniknęła (albo gość chce sprawdzić): wstrzymane wracają. */
  unlock(): void {
    this.hold = null;
    this.unlockEpoch++;
    this.requeue("locked", "closed", "gone");
    this.pump();
  }

  retry(id: string): void {
    const item = this.find(id);
    if (item?.status !== "failed" && !item?.limit) return;
    this.update(id, {
      status: "queued",
      attempts: 0,
      manual: false,
      limit: undefined,
      message: undefined,
      progress: 0,
    });
    this.pump();
  }

  /** Usuwa plik z kolejki; trwającą wysyłkę przerywa. */
  remove(id: string): void {
    if (!this.find(id)) return;
    this.running.get(id)?.abort();
    this.timers.get(id)?.();
    this.timers.delete(id);
    this.items = this.items.filter((entry) => entry.id !== id);
    this.emit();
    this.pump();
  }

  /** Wywoływane przez zdarzenia `online` / `offline` przeglądarki. */
  setOnline(online: boolean): void {
    if (!online) {
      this.holdQueued("offline");
      return;
    }
    this.requeue("offline");
    this.pump();
  }

  private pump(): void {
    if (!this.deps.isOnline()) {
      this.holdQueued("offline");
      return;
    }
    if (this.hold) this.holdQueued(HOLD_STATUS[this.hold]);
    let active = this.items.filter((item) => ACTIVE.has(item.status)).length;
    for (const { id } of this.items) {
      if (active >= this.concurrency) break;
      if (this.find(id)?.status !== "queued") continue;
      active++;
      void this.run(id);
    }
  }

  private holdQueued(status: "offline" | "locked" | "closed" | "gone"): void {
    for (const item of this.items) {
      if (item.status !== "queued") continue;
      if (status === "closed" && this.deps.canFinish?.(item)) continue;
      this.update(item.id, { status });
    }
  }

  private requeue(...statuses: UploadStatus[]): void {
    for (const item of this.items) {
      if (statuses.includes(item.status)) {
        this.update(item.id, { status: "queued" });
      }
    }
  }

  private async run(id: string): Promise<void> {
    this.update(id, { status: "preparing", progress: 0 });
    const item = this.find(id);
    if (!item) return;
    const epoch = this.unlockEpoch;
    const controller = new AbortController();
    this.running.set(id, controller);
    try {
      await this.deps.process(item, {
        onProgress: (progress) =>
          this.update(id, {
            status: "uploading",
            progress: Math.min(1, progress),
          }),
        setThumbUrl: (thumbUrl) => this.update(id, { thumbUrl }),
        signal: controller.signal,
      });
      this.update(id, { status: "done", progress: 1 });
      this.settle(id);
    } catch (error) {
      // Usunięty w trakcie: nie ma czego rozliczać.
      if (!controller.signal.aborted) this.handleFailure(id, error, epoch);
    }
    this.running.delete(id);
    this.pump();
  }

  private settle(id: string): void {
    const item = this.find(id);
    if (item) this.deps.onSettled?.(item);
  }

  private handleFailure(id: string, error: unknown, epoch: number): void {
    const item = this.find(id);
    if (!item) return;
    const uploadError =
      error instanceof UploadError
        ? error
        : new UploadError(UPLOAD_FAILED_MESSAGE, true);

    if (uploadError.dropped) {
      this.remove(id);
      return;
    }
    // Wstrzymanie nie zużywa prób i nie odrzuca pliku.
    if (uploadError.hold) {
      // Spóźniona odpowiedź sprzed odblokowania: po prostu próbujemy jeszcze raz.
      const late = epoch !== this.unlockEpoch;
      if (!late) this.hold = uploadError.hold;
      this.update(id, {
        status: late ? "queued" : HOLD_STATUS[uploadError.hold],
        progress: 0,
      });
      return;
    }
    if (uploadError.manual || !uploadError.retryable) {
      this.update(id, {
        status: uploadError.manual ? "failed" : "rejected",
        manual: uploadError.manual,
        limit: uploadError.limit,
        message: uploadError.message,
        progress: 0,
      });
      this.settle(id);
      return;
    }
    // Brak sieci nie zużywa prób — czekamy na zdarzenie `online`.
    if (!this.deps.isOnline()) {
      this.update(id, { status: "offline", progress: 0 });
      return;
    }
    const delay = this.backoffMs[item.attempts];
    if (delay === undefined) {
      this.update(id, {
        status: "failed",
        message: uploadError.message,
        progress: 0,
      });
      this.settle(id);
      return;
    }
    this.update(id, {
      status: "retrying",
      attempts: item.attempts + 1,
      progress: 0,
    });
    this.timers.set(
      id,
      this.deps.schedule(() => {
        this.timers.delete(id);
        if (this.find(id)?.status !== "retrying") return;
        this.update(id, { status: "queued" });
        this.pump();
      }, delay),
    );
  }

  private find(id: string): UploadItem<T> | undefined {
    return this.items.find((item) => item.id === id);
  }

  private update(id: string, patch: Partial<UploadItem<T>>): void {
    this.items = this.items.map((item) =>
      item.id === id ? { ...item, ...patch } : item,
    );
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
