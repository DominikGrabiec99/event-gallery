/**
 * Odtwarzanie kolejki z telefonu i podział plików między karty: karta, która
 * odpowiada na „kto żyje”, wysyła swoje; po pozostałych przejmujemy pliki
 * atomową zmianą właściciela. Duplikaty i tak wyklucza serwer.
 */
import { sleep } from "@/lib/async/retry";
import type { UploadRecord } from "@/lib/validation/upload-record";
import { isPending, type QueueEntry, type UploadQueue } from "./queue";
import { lostFileMessage, type UploadPayload } from "./transport";
import type { UploadVault } from "./vault";

const CHANNEL = "event-gallery:uploads";
const ANSWER_MS = 1_000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_INTERRUPTIONS = 3;
const INTERRUPTED_MESSAGE =
  "Wysyłanie tego pliku kilka razy się przerwało. Naciśnij „Ponów”.";

type Message =
  | { type: "who" | "released"; from: string }
  | { type: "alive"; from: string; to: string };

export type RestoreState = {
  /** Ile plików tego wydarzenia wysyła inna karta. */
  elsewhere: number;
  /** Pliki odtworzone z telefonu i wysyłane. */
  resumed: ReadonlySet<string>;
};

export const NOTHING_RESTORED: RestoreState = {
  elsewhere: 0,
  resumed: new Set(),
};

export function createUploadRestorer(options: {
  eventId: string;
  token: string;
  queue: UploadQueue<UploadPayload>;
  vault: UploadVault;
  answerMs?: number;
  now?: () => number;
}) {
  const { eventId, token, queue, vault } = options;
  const answerMs = options.answerMs ?? ANSWER_MS;
  const now = options.now ?? Date.now;
  const me = vault.tabId;
  let state = NOTHING_RESTORED;
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | null = null;
  let answers: Set<string> | null = null;
  let stopped = true;
  let scanning: Promise<void> = Promise.resolve();

  function setState(next: Partial<RestoreState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function post(message: Message) {
    channel?.postMessage(message);
  }

  /** Karty, które odpowiedziały; bez BroadcastChannel nikogo nie czekamy. */
  async function aliveTabs(): Promise<Set<string>> {
    const alive = new Set<string>();
    if (!channel) return alive;
    answers = alive;
    post({ type: "who", from: me() });
    await sleep(answerMs);
    answers = null;
    return alive;
  }

  function toEntry(record: UploadRecord): QueueEntry<UploadPayload> {
    // Bez zawartości da się najwyżej potwierdzić plik już zarejestrowany.
    const sendable =
      record.state !== "waiting" || record.file === "stored" || !!record.sent;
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
        stored: record.file === "stored",
        unclaimed: !sendable,
      },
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

  async function scanOnce(): Promise<void> {
    if (stopped) return;
    const records = await vault.list();
    const expired = records.filter(
      (record) => record.createdAt < now() - MAX_AGE_MS,
    );
    if (expired.length) vault.remove(expired.map((record) => record.id));
    const mine = records
      .filter(
        (record) =>
          record.eventId === eventId &&
          record.state !== "form" &&
          !expired.includes(record),
      )
      .sort((a, b) => a.createdAt - b.createdAt);
    const alive = mine.some((record) => record.owner !== me())
      ? await aliveTabs()
      : new Set<string>();

    const entries: QueueEntry<UploadPayload>[] = [];
    let elsewhere = 0;
    for (const record of mine) {
      if (stopped) return;
      const current = queued(record.id);
      if (record.owner !== me() && alive.has(record.owner)) {
        elsewhere++;
        if (current) queue.remove(record.id);
        continue;
      }
      const entry = toEntry(record);
      // Pozycja „nie zdążyliśmy zapisać”, która jednak ma już zawartość.
      if (current?.payload.unclaimed && !entry.payload.unclaimed) {
        queue.remove(record.id);
      } else if (current) {
        continue;
      }
      if (
        !entry.payload.unclaimed &&
        record.owner !== me() &&
        !(await vault.claim(record.id, record.owner, token))
      ) {
        continue;
      }
      if (entry.manualMessage && record.state !== "manual") {
        vault.markManual(record.id, entry.manualMessage);
      }
      vault.adopt(record.id, record.file === "stored");
      entries.push(entry);
    }
    if (stopped) return;

    const resumed = entries.filter(
      (entry) => !entry.rejectMessage && !entry.manualMessage,
    );
    setState({
      elsewhere,
      resumed: new Set([...state.resumed, ...resumed.map((e) => e.id!)]),
    });
    queue.add(entries);
  }

  /** Jedno przejrzenie naraz. */
  function scan(): Promise<void> {
    scanning = scanning.then(scanOnce);
    return scanning;
  }

  /** Po powrocie z tła: porzuca pliki, które w tym czasie przejęła inna karta. */
  async function releaseLost(): Promise<void> {
    const records = await vault.list();
    for (const record of records) {
      const item = queued(record.id);
      if (
        item &&
        isPending(item) &&
        !item.payload.unclaimed &&
        record.owner !== me()
      ) {
        queue.remove(record.id);
      }
    }
    await scan();
  }

  function start(): () => void {
    stopped = false;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.type === "who") {
          post({ type: "alive", from: me(), to: data.from });
        } else if (data.type === "alive") {
          if (data.to === me()) answers?.add(data.from);
        } else {
          void scan();
        }
      };
    }
    void scan();
    return () => {
      stopped = true;
      channel?.close();
      channel = null;
    };
  }

  return {
    start,
    scan,
    releaseLost,
    /** Karta znika albo idzie w tło na dobre: inne mogą przejąć jej pliki. */
    announceLeaving: () => post({ type: "released", from: me() }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
  };
}
