/**
 * Odtwarzanie kolejki z telefonu i podział plików między karty: karta, która
 * odpowiada na „kto żyje”, wysyła swoje; po pozostałych przejmujemy pliki
 * atomową zmianą właściciela. Duplikaty i tak wyklucza serwer.
 */
import { sleep } from "@/lib/async/retry";
import type { UploadRecord } from "@/lib/validation/upload-record";
import type { QueueEntry, UploadQueue } from "./queue";
import { lostFileMessage, type UploadPayload } from "./transport";
import type { UploadVault } from "./vault";

const CHANNEL = "event-gallery:uploads";
const ANSWER_MS = 1_000;
/** Tyle telefon przechowuje niewysłane pliki. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_INTERRUPTIONS = 3;
const INTERRUPTED_MESSAGE =
  "Wysyłanie tego pliku kilka razy się przerwało. Naciśnij „Ponów”.";

type Question = {
  type: "who";
  from: string;
  token: string;
  /** Czy pytający może teraz wysyłać. */
  able: boolean;
  /** Kiedy otwarto jego stronę. */
  since: number;
};

type Message =
  | Question
  /** `yields` = żyję, ale moje pliki przejmij, bo ty możesz je wysłać. */
  | { type: "alive"; from: string; to: string; yields: boolean }
  /** `claimed` = przejąłem pliki; `released` / `changed` = sprawdź magazyn. */
  | { type: "claimed" | "released" | "changed"; from: string };

export type RestoreState = {
  /** Ile plików tego wydarzenia wysyła teraz inna karta. */
  elsewhere: number;
  /** Część z nich już poszła: nie ogłaszamy wtedy kolejnych liczb. */
  elsewhereShrunk: boolean;
  /** Pliki odtworzone z telefonu i wysyłane. */
  resumed: ReadonlySet<string>;
};

export const NOTHING_RESTORED: RestoreState = {
  elsewhere: 0,
  elsewhereShrunk: false,
  resumed: new Set(),
};

export function createUploadRestorer(options: {
  eventId: string;
  token: string;
  queue: UploadQueue<UploadPayload>;
  vault: UploadVault;
  /** Czy serwer pokazał tej karcie otwarte dodawanie. */
  canSend?: () => boolean;
  answerMs?: number;
  now?: () => number;
}) {
  const { eventId, token, queue, vault } = options;
  const answerMs = options.answerMs ?? ANSWER_MS;
  const now = options.now ?? Date.now;
  const me = vault.tabId;
  const since = now();
  const able = () => (options.canSend?.() ?? true) && !queue.isHeld;
  let state = NOTHING_RESTORED;
  /** Najwięcej plików widzianych naraz w innych kartach. */
  let peak = 0;
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | null = null;
  /** Karty, które odpowiedziały → czy ustępują. */
  let answers: Map<string, boolean> | null = null;
  let stopped = true;
  let scanning: Promise<void> = Promise.resolve();
  /** Zlecone, ale jeszcze nierozpoczęte przejrzenie. */
  let next: { takeProblems: boolean } | null = null;

  function setState(changes: Partial<RestoreState>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }

  function post(message: Message) {
    channel?.postMessage(message);
  }

  /** Bez BroadcastChannel nikogo nie czekamy. */
  async function aliveTabs(): Promise<Map<string, boolean>> {
    const alive = new Map<string, boolean>();
    if (!channel) return alive;
    answers = alive;
    post({ type: "who", from: me(), token, able: able(), since });
    await sleep(answerMs);
    answers = null;
    return alive;
  }

  /**
   * Karta wstrzymana (hasło, zamknięte, stary link) nie blokuje tej, która
   * może wysyłać.
   */
  function yieldsTo(asker: Question): boolean {
    return (
      asker.able && (!able() || (asker.token !== token && asker.since > since))
    );
  }

  function toEntry(
    record: UploadRecord,
    stored: boolean,
  ): QueueEntry<UploadPayload> {
    // Bez zawartości da się najwyżej potwierdzić plik już wysłany; `none` =
    // odrzucony na dobre, zawartość nie jest potrzebna.
    const sendable = stored || !!record.sent || record.file === "none";
    const interrupted =
      record.state === "waiting" &&
      !record.sent &&
      record.interruptions >= MAX_INTERRUPTIONS;
    return {
      id: record.id,
      name: record.name,
      sizeBytes: record.sizeBytes,
      payload: {
        file: null,
        mime: record.mime,
        wish: record.wish,
        guestId: record.guestId,
        guestName: record.guestName,
        mediaId: record.mediaId,
        sent: record.sent,
        stored,
        unclaimed: !sendable,
      },
      // „Ponów” po zmianie limitu tylko, gdy jest co wysłać.
      limit: stored || record.sent ? record.limit : undefined,
      rejectMessage:
        record.state === "rejected"
          ? record.message
          : !sendable && !record.mediaId
            ? lostFileMessage(record.name)
            : undefined,
      manualMessage:
        record.state === "manual"
          ? record.message
          : sendable && interrupted
            ? INTERRUPTED_MESSAGE
            : undefined,
    };
  }

  const queued = (id: string) =>
    queue.getSnapshot().find((item) => item.id === id);

  /**
   * Odczyt magazynu razem z tym, co było w kolejce przed nim: pliku dodanego
   * w trakcie odczytu jego wynik jeszcze nie zna.
   */
  async function read() {
    const items = queue.getSnapshot();
    const records = await vault.list();
    return records && { items, ...records };
  }

  /**
   * `takeProblems`: gość właśnie patrzy na tę kartę, więc pliki wymagające
   * jego decyzji przychodzą tutaj także od żywej karty.
   */
  async function scanOnce(takeProblems: boolean): Promise<void> {
    if (stopped) return;
    const found = await read();
    if (!found) return;
    const { items, records, removed } = found;
    // „Nie zdążyliśmy zapisać”, a właściciel jednak wysłał: nie ma czego dodawać.
    for (const item of items) {
      if (item.payload.unclaimed && removed.has(item.id)) {
        queue.remove(item.id);
      }
    }
    const mine = records
      .filter(
        (record) =>
          record.eventId === eventId &&
          record.state !== "form" &&
          record.createdAt >= now() - MAX_AGE_MS,
      )
      .sort((a, b) => a.createdAt - b.createdAt);
    const alive = mine.some(vault.isForeign)
      ? await aliveTabs()
      : new Map<string, boolean>();

    const entries: QueueEntry<UploadPayload>[] = [];
    let elsewhere = 0;
    let claimed = false;
    for (const record of mine) {
      if (stopped) return;
      const foreign = vault.isForeign(record);
      const yields = alive.get(record.owner);
      const problem = record.state !== "waiting";
      if (foreign && yields === false && !(problem && takeProblems)) {
        if (!problem) elsewhere++;
        if (queued(record.id)) queue.remove(record.id);
        continue;
      }
      const current = queued(record.id);
      if (current && !current.payload.unclaimed) {
        // Mamy go w kolejce, a zapisany właściciel zniknął: znów jest nasz.
        if (foreign) {
          claimed =
            (await vault.claim(record.id, record.owner, token)) || claimed;
        }
        continue;
      }
      const entry = toEntry(record, await vault.isStored(record));
      if (entry.payload.unclaimed) {
        // Żywa karta może mieć ten plik w pamięci i go wysłać.
        if (current || (foreign && yields !== undefined)) continue;
      } else {
        if (current) queue.remove(record.id);
        if (foreign) {
          if (!(await vault.claim(record.id, record.owner, token))) continue;
          claimed = true;
        }
      }
      if (entry.manualMessage && record.state !== "manual") {
        vault.markManual(record.id, entry.manualMessage);
      }
      vault.adopt(record.id, entry.payload.stored === true);
      entries.push(entry);
    }
    if (stopped) return;

    const resumed = entries.filter(
      (entry) => !entry.rejectMessage && !entry.manualMessage,
    );
    peak = elsewhere && Math.max(peak, elsewhere);
    setState({
      elsewhere,
      elsewhereShrunk: elsewhere < peak,
      resumed: new Set([...state.resumed, ...resumed.map((e) => e.id!)]),
    });
    queue.add(entries);
    if (claimed) post({ type: "claimed", from: me() });
  }

  /** Jedno przejrzenie naraz; zlecenia w trakcie łączą się w jedno następne. */
  function scan({ takeProblems = false } = {}): Promise<void> {
    if (next) {
      next.takeProblems ||= takeProblems;
      return scanning;
    }
    const request = (next = { takeProblems });
    scanning = scanning.then(() => {
      next = null;
      return scanOnce(request.takeProblems);
    });
    return scanning;
  }

  /** Porzuca pliki, które przejęła, wysłała albo usunęła inna karta. */
  async function dropLost(): Promise<void> {
    const found = await read();
    if (!found) return;
    for (const item of found.items) {
      if (item.status === "done" || item.payload.unclaimed) continue;
      const record = found.records.find((entry) => entry.id === item.id);
      const lost = record
        ? vault.isForeign(record)
        : found.removed.has(item.id);
      if (lost) queue.remove(item.id);
      // Magazyn wyczyszczony bez śladu: nie obiecujemy już, że plik poczeka.
      else if (!record && vault.getStates().get(item.id) === "saved") {
        item.payload.stored = false;
        vault.adopt(item.id, false);
      }
    }
  }

  /** Po powrocie z tła. */
  async function resume(): Promise<void> {
    await dropLost();
    await scan({ takeProblems: true });
  }

  function start(): () => void {
    stopped = false;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.type === "who") {
          post({
            type: "alive",
            from: me(),
            to: data.from,
            yields: yieldsTo(data),
          });
        } else if (data.type === "alive") {
          if (data.to === me()) answers?.set(data.from, data.yields);
        } else if (data.type === "claimed") {
          void dropLost().then(() => scan());
        } else {
          void scan();
        }
      };
    }
    void scan({ takeProblems: true }).then(() => {
      if (!stopped) vault.sweep(now() - MAX_AGE_MS);
    });
    return () => {
      stopped = true;
      channel?.close();
      channel = null;
    };
  }

  return {
    start,
    scan,
    resume,
    /** Karta znika albo idzie w tło na dobre: inne mogą przejąć jej pliki. */
    announceLeaving: () => post({ type: "released", from: me() }),
    /** Plik zniknął z magazynu (wysłany): inne karty niech sprawdzą. */
    announceChange: () => post({ type: "changed", from: me() }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
  };
}
