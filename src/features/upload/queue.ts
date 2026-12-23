/**
 * Kolejka wysyłek niezależna od Reacta i przeglądarki (testowalna z fałszywymi
 * timerami): max N równoległych wysyłek, ponowienia z narastającym odstępem,
 * wstrzymanie przy braku internetu i wznowienie po jego powrocie.
 */

export type UploadStatus =
  | "queued"
  | "preparing"
  | "uploading"
  | "retrying"
  | "offline"
  | "locked"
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
};

/**
 * Błąd wysyłki; `retryable` = warto spróbować ponownie automatycznie,
 * `needsPassword` = plik czeka, aż gość poda hasło wydarzenia.
 */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly needsPassword = false,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

export type ProcessContext = {
  onProgress(progress: number): void;
  setThumbUrl(url: string): void;
};

export type QueueDeps<T> = {
  process(item: UploadItem<T>, context: ProcessContext): Promise<void>;
  isOnline(): boolean;
  /** Planuje wywołanie; zwraca funkcję anulującą. */
  schedule(callback: () => void, delayMs: number): () => void;
  concurrency?: number;
  backoffMs?: readonly number[];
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
  private nextId = 0;
  /** Serwer czeka na hasło: nie wysyłamy nic do `unlock()`. */
  private locked = false;
  /** Rośnie przy `unlock()`; 401 z próby zaczętej wcześniej jest spóźnione. */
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

  /** Dodaje pliki; `rejectMessage` oznacza plik odrzucony od razu (np. zły format). */
  add(
    entries: {
      name: string;
      sizeBytes: number;
      payload: T;
      rejectMessage?: string;
    }[],
  ): void {
    const added = entries.map<UploadItem<T>>((entry) => ({
      id: `upload-${++this.nextId}`,
      name: entry.name,
      sizeBytes: entry.sizeBytes,
      payload: entry.payload,
      status: entry.rejectMessage ? "rejected" : "queued",
      message: entry.rejectMessage,
      progress: 0,
      attempts: 0,
    }));
    this.items = [...this.items, ...added];
    this.emit();
    this.pump();
  }

  /** Wraca do widoku z dostępem: działa tylko, gdy kolejka czeka na hasło. */
  resume(): void {
    if (this.locked) this.unlock();
  }

  /** Gość właśnie uzyskał dostęp: wstrzymane pliki wracają do kolejki. */
  unlock(): void {
    this.locked = false;
    this.unlockEpoch++;
    this.requeue("locked");
    this.pump();
  }

  retry(id: string): void {
    const item = this.find(id);
    if (item?.status !== "failed") return;
    this.update(id, {
      status: "queued",
      attempts: 0,
      message: undefined,
      progress: 0,
    });
    this.pump();
  }

  remove(id: string): void {
    const item = this.find(id);
    if (!item || ACTIVE.has(item.status)) return;
    this.timers.get(id)?.();
    this.timers.delete(id);
    this.items = this.items.filter((entry) => entry.id !== id);
    this.emit();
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
    if (this.locked) {
      this.holdQueued("locked");
      return;
    }
    let active = this.items.filter((item) => ACTIVE.has(item.status)).length;
    for (const item of this.items) {
      if (active >= this.concurrency) break;
      if (item.status !== "queued") continue;
      active++;
      void this.run(item.id);
    }
  }

  private holdQueued(status: "offline" | "locked"): void {
    for (const item of this.items) {
      if (item.status === "queued") this.update(item.id, { status });
    }
  }

  private requeue(status: "offline" | "locked"): void {
    for (const item of this.items) {
      if (item.status === status) this.update(item.id, { status: "queued" });
    }
  }

  private async run(id: string): Promise<void> {
    this.update(id, { status: "preparing", progress: 0 });
    const item = this.find(id);
    if (!item) return;
    const epoch = this.unlockEpoch;
    try {
      await this.deps.process(item, {
        onProgress: (progress) =>
          this.update(id, {
            status: "uploading",
            progress: Math.min(1, progress),
          }),
        setThumbUrl: (thumbUrl) => this.update(id, { thumbUrl }),
      });
      this.update(id, { status: "done", progress: 1 });
    } catch (error) {
      this.handleFailure(id, error, epoch);
    }
    this.pump();
  }

  private handleFailure(id: string, error: unknown, epoch: number): void {
    const item = this.find(id);
    if (!item) return;
    const uploadError =
      error instanceof UploadError
        ? error
        : new UploadError(UPLOAD_FAILED_MESSAGE, true);

    // Brak hasła nie zużywa prób i nie odrzuca pliku.
    if (uploadError.needsPassword) {
      // Spóźniona odpowiedź sprzed odblokowania: po prostu próbujemy jeszcze raz.
      const late = epoch !== this.unlockEpoch;
      if (!late) this.locked = true;
      this.update(id, { status: late ? "queued" : "locked", progress: 0 });
      return;
    }
    if (!uploadError.retryable) {
      this.update(id, { status: "rejected", message: uploadError.message });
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
