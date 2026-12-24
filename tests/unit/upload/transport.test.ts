/**
 * Procesor z prawdziwą logiką serwera (D1 w pamięci) za atrapami fetch i XHR:
 * karta ginie w każdym momencie wysyłki, a po powrocie w galerii ma być
 * dokładnie jeden plik.
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLimitsStore } from "@/features/upload/limits-store";
import { inspectMedia } from "@/features/upload/media-info";
import { uploadNotices } from "@/features/upload/messages";
import { UploadQueue } from "@/features/upload/queue";
import { createUploadRestorer } from "@/features/upload/restore";
import { completeUpload, createUpload } from "@/features/upload/server";
import {
  createUploadProcessor,
  type UploadPayload,
} from "@/features/upload/transport";
import { createUploadVault } from "@/features/upload/vault";
import { media } from "@/lib/db/schema";
import { parseEventLimits, guestLimits } from "@/lib/validation/limits";
import {
  createTestStorage,
  seedEvent,
  type SeededEvent,
} from "../../helpers/db";
import { createMemoryUploadStore } from "../../helpers/memory-upload-store";
import { newUpload, settle } from "../../helpers/uploads";
import { setupTestDb } from "../../helpers/setup-test-db";

vi.mock("@/features/upload/media-info", () => ({
  inspectMedia: vi.fn(async () => ({ thumb: new Blob(["mini"]) })),
}));

type Step = "register" | "thumb" | "original" | "complete";
/** `lost` = żądanie doszło do serwera, odpowiedź nie; `before` = nie doszło. */
type Death = { step: Step; moment: "before" | "lost" };

const ctx = setupTestDb();
const { bucket, storage } = createTestStorage();
let event: SeededEvent;
let death: Death | null = null;
let online = true;
/** Numer żywej karty: żądania z poprzednich zostają bez odpowiedzi. */
let generation = 0;
let calls: Step[] = [];
/** Storage odmówi następnego PUT oryginału (wygasły presigned URL). */
let expiredPut = false;
const stops: (() => void)[] = [];

beforeEach(async () => {
  event = await seedEvent(ctx.db);
  death = null;
  online = true;
  calls = [];
  expiredPut = false;
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
});
afterEach(() => {
  generation++;
  stops.splice(0).forEach((stop) => stop());
  vi.unstubAllGlobals();
});

/** Wykonuje żądanie „sieciowe”, o ile karta akurat w nim nie ginie. */
async function network<T>(step: Step, run: () => Promise<T>): Promise<T> {
  const tab = generation;
  calls.push(step);
  if (death?.step === step) {
    if (death.moment === "lost") await run();
    death = null;
    generation++;
  }
  if (tab !== generation) return new Promise<T>(() => {});
  return run();
}

async function fakeFetch(url: string, init: RequestInit): Promise<Response> {
  const body = JSON.parse(String(init.body));
  const mediaId = /uploads\/([^/]+)\/complete$/.exec(url)?.[1];
  return network(mediaId ? "complete" : "register", async () => {
    const result = mediaId
      ? await completeUpload(ctx.db, storage, event, mediaId, body.guestId)
      : await createUpload(ctx.db, storage, event, body, "hash");
    return result instanceof Response ? result : Response.json(result);
  });
}

class FakeRequest {
  upload: { onprogress?: () => void } = {};
  status = 0;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  private url = "";
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send(body: Blob) {
    const step = this.url.includes("/thumbs/") ? "thumb" : "original";
    void network(step, async () => {
      if (expiredPut && step === "original") {
        expiredPut = false;
        this.status = 403;
        return;
      }
      const key = this.url.replace("/api/dev-storage/", "");
      await bucket.put(key, await body.arrayBuffer());
      this.status = 200;
    }).then(() => this.onload?.());
  }
}

function openTab(
  memory: ReturnType<typeof createMemoryUploadStore>,
  { retries = true } = {},
) {
  const tabId = crypto.randomUUID();
  const vault = createUploadVault(memory.store, { tabId: () => tabId });
  const queue = new UploadQueue<UploadPayload>({
    process: createUploadProcessor({
      token: event.token,
      limits: createLimitsStore(guestLimits(event), async () =>
        guestLimits(event),
      ),
      journal: vault.journal,
    }),
    isOnline: () => online,
    schedule: (callback) => {
      if (!retries) return () => {};
      const timer = setTimeout(callback, 1);
      return () => clearTimeout(timer);
    },
    canFinish: (item) => Boolean(item.payload.mediaId),
    onSettled: (item) => vault.settle(item),
  });
  const restorer = createUploadRestorer({
    eventId: event.id,
    token: event.token,
    queue,
    vault,
    answerMs: 5,
  });
  const status = () => queue.getSnapshot()[0]?.status;
  return { vault, queue, restorer, status };
}

/** Gość dodaje plik tak jak w przeglądarce: zapis, potem kolejka. */
function add(tab: ReturnType<typeof openTab>) {
  const upload = newUpload({ eventId: event.id, owner: tab.vault.tabId() });
  tab.vault.add([upload]);
  const { id, guestId, guestName, name } = upload.record;
  tab.queue.add([
    {
      id,
      name,
      sizeBytes: upload.file.size,
      payload: { file: upload.file, mime: "image/jpeg", guestId, guestName },
    },
  ]);
  return upload;
}

/** Nowa karta po ubiciu poprzedniej: odtwarza i kończy. */
async function reload(memory: ReturnType<typeof createMemoryUploadStore>) {
  const tab = openTab(memory);
  stops.push(tab.restorer.start());
  await tab.restorer.scan();
  return tab;
}

const rows = () =>
  ctx.db.select().from(media).where(eq(media.eventId, event.id));

async function expectOneVisible(
  memory: ReturnType<typeof createMemoryUploadStore>,
) {
  await vi.waitFor(async () => {
    expect(memory.live()).toEqual([]);
  });
  expect(await rows()).toMatchObject([{ status: "visible" }]);
  expect((await rows())[0].thumbKey).not.toBeNull();
  expect(memory.files.size).toBe(0);
}

describe("karta ginie w trakcie wysyłki", () => {
  it.each<Death>([
    { step: "register", moment: "before" },
    { step: "register", moment: "lost" },
    { step: "thumb", moment: "before" },
    { step: "thumb", moment: "lost" },
    { step: "original", moment: "before" },
    { step: "original", moment: "lost" },
    { step: "complete", moment: "before" },
    { step: "complete", moment: "lost" },
  ])("$step ($moment): po powrocie jeden plik", async (crash) => {
    const memory = createMemoryUploadStore();
    death = crash;
    add(openTab(memory));
    await vi.waitFor(() => expect(death).toBeNull());
    await settle();
    expect(memory.records.size).toBe(1);

    calls = [];
    await reload(memory);
    await expectOneVisible(memory);
    // Po wysłaniu całości wystarcza samo potwierdzenie.
    if (crash.step === "complete") expect(calls).toEqual(["complete"]);
  });

  it("potwierdzenie po obniżeniu limitu i zamknięciu nadal kończy plik", async () => {
    const memory = createMemoryUploadStore();
    death = { step: "complete", moment: "before" };
    add(openTab(memory));
    await vi.waitFor(() => expect(death).toBeNull());
    event.limits.photoMb = 0;
    await reload(memory);
    await expectOneVisible(memory);
  });
});

it("po wygaśnięciu adresu PUT bierze świeży, bez duplikatu", async () => {
  const memory = createMemoryUploadStore();
  expiredPut = true;
  const tab = openTab(memory);
  add(tab);
  await vi.waitFor(() => expect(tab.status()).toBe("done"));
  await expectOneVisible(memory);
  expect(calls).toEqual([
    "register",
    "thumb",
    "original",
    // Plik nie dotarł, więc potwierdzenie odsyła do nowej rejestracji.
    "complete",
    "register",
    "thumb",
    "original",
    "complete",
  ]);
});

describe("plik zniknął z galerii", () => {
  async function killedAt(step: Step) {
    const memory = createMemoryUploadStore();
    death = { step, moment: "before" };
    add(openTab(memory));
    await vi.waitFor(() => expect(death).toBeNull());
    await settle();
    await ctx.db.delete(media).where(eq(media.eventId, event.id));
    return memory;
  }

  it("po wysłaniu: czeka na świadome „Ponów”", async () => {
    const memory = await killedAt("complete");
    const tab = await reload(memory);
    await vi.waitFor(() => expect(tab.status()).toBe("failed"));
    expect(tab.queue.getSnapshot()[0]).toMatchObject({
      manual: true,
      message: expect.stringContaining("nie ma już w galerii"),
    });
    await settle();
    expect(await rows()).toHaveLength(0);
    expect([...memory.records.values()]).toMatchObject([
      { state: "manual", sent: false },
    ]);

    const { id } = tab.queue.getSnapshot()[0];
    tab.vault.retry(id);
    tab.queue.retry(id);
    await expectOneVisible(memory);
  });

  it("przed wysłaniem: rejestruje od nowa", async () => {
    const memory = await killedAt("original");
    await reload(memory);
    await expectOneVisible(memory);
  });
});

describe("miniatura", () => {
  it("nieudaną próbuje zrobić jeszcze raz przy ponowieniu", async () => {
    vi.mocked(inspectMedia).mockClear();
    vi.mocked(inspectMedia).mockResolvedValueOnce({ thumb: null });
    // Pierwsza rejestracja nie dochodzi, więc kolejka ponawia.
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch).mockRejectedValueOnce(new TypeError("Failed to fetch")),
    );
    const tab = openTab(createMemoryUploadStore());
    add(tab);
    await vi.waitFor(() => expect(tab.status()).toBe("done"));
    expect(inspectMedia).toHaveBeenCalledTimes(2);
    expect(calls).toContain("thumb");
  });
});

describe("odmowa przez limit", () => {
  it("zachowuje plik i pozwala ponowić po podniesieniu limitu", async () => {
    const memory = createMemoryUploadStore();
    const tab = openTab(memory);
    event.limits.photoMb = 0;
    add(tab);
    await vi.waitFor(() => expect(tab.status()).toBe("rejected"));
    await settle();
    const { id, limit } = tab.queue.getSnapshot()[0];
    expect(limit).toEqual({ durationS: undefined });
    expect(memory.files.has(id)).toBe(true);
    expect(memory.get(id)).toMatchObject({ state: "rejected", limit: {} });

    event.limits.photoMb = 30;
    // Nowa karta po przeładowaniu dostaje świeże limity.
    const next = await reload(memory);
    await vi.waitFor(() => expect(next.status()).toBe("rejected"));
    next.vault.retry(id);
    next.queue.retry(id);
    await expectOneVisible(memory);
  });
});

describe("zawartość pliku", () => {
  const unreadable = () => {
    const file = new File(["zdjecie"], "IMG_1.jpg", { type: "image/jpeg" });
    file.slice = () => {
      throw new Error("NotReadableError");
    };
    return file;
  };

  /** Plik czeka w kolejce offline i w tym czasie przestaje dać się czytać. */
  async function sendUnreadable(
    memory: ReturnType<typeof createMemoryUploadStore>,
  ) {
    const tab = openTab(memory);
    online = false;
    add(tab);
    await settle();
    Object.assign(tab.queue.getSnapshot()[0].payload, { file: unreadable() });
    online = true;
    tab.queue.setOnline(true);
    return tab;
  }

  it("nieczytelny plik z pamięci zastępuje kopia z telefonu", async () => {
    const memory = createMemoryUploadStore();
    await sendUnreadable(memory);
    await expectOneVisible(memory);
  });

  it("bez kopii: „dodaj go ponownie”, bez kasowania rekordu", async () => {
    const memory = createMemoryUploadStore();
    memory.faults.fail.add("putFile");
    const tab = await sendUnreadable(memory);
    await vi.waitFor(() => expect(tab.status()).toBe("failed"));
    await settle();
    expect(tab.queue.getSnapshot()[0].message).toContain(
      "Nie da się odczytać pliku",
    );
    expect([...memory.records.values()]).toMatchObject([{ state: "manual" }]);
  });

  /** Plik, którego odczyt zawodzi, dopóki `broken`. */
  function flaky(memory: ReturnType<typeof createMemoryUploadStore>) {
    const state = { broken: true };
    const getFile = memory.store.getFile;
    memory.store.getFile = async (id) => {
      const file = await getFile(id);
      if (file) {
        const slice = File.prototype.slice.bind(file);
        file.slice = (...args) => {
          if (state.broken) throw new Error("NotReadableError");
          return slice(...args);
        };
      }
      return file;
    };
    return state;
  }

  it("odczyt przerwany przy zamykaniu strony: nowa wysyła sama", async () => {
    const memory = createMemoryUploadStore();
    const reading = flaky(memory);
    // Strona znika przed ponowieniem.
    const dying = openTab(memory, { retries: false });
    online = false;
    add(dying);
    await settle();
    Object.assign(dying.queue.getSnapshot()[0].payload, { file: unreadable() });
    online = true;
    dying.queue.setOnline(true);
    await vi.waitFor(() => expect(dying.status()).toBe("retrying"));
    await settle();
    expect([...memory.records.values()]).toMatchObject([
      { state: "waiting", readFailures: 1 },
    ]);

    reading.broken = false;
    await reload(memory);
    await expectOneVisible(memory);
  });

  it("trwale nieczytelny kończy się po kilku próbach i widać go w pasku", async () => {
    const memory = createMemoryUploadStore();
    flaky(memory);
    const first = await sendUnreadable(memory);
    await vi.waitFor(() => expect(first.status()).toBe("failed"));
    await settle();
    expect([...memory.records.values()]).toMatchObject([
      { state: "manual", readFailures: 5 },
    ]);
    expect(calls).toEqual([]);

    const next = await reload(memory);
    await vi.waitFor(() => expect(next.status()).toBe("failed"));
    expect(
      uploadNotices(
        next.queue.getSnapshot(),
        next.vault.getStates(),
        next.restorer.getState(),
        guestLimits({
          limits: parseEventLimits(null),
          maxVideoSeconds: 60,
        }),
      ),
    ).toEqual([{ text: "1 plik czeka na „Ponów”." }]);
    expect(calls).toEqual([]);
  });

  it("magazyn, który nie działa, nie przeszkadza w wysyłce", async () => {
    const memory = createMemoryUploadStore();
    for (const name of ["put", "update", "putFile", "remove"] as const) {
      memory.faults.fail.add(name);
    }
    const tab = openTab(memory);
    add(tab);
    await vi.waitFor(() => expect(tab.status()).toBe("done"));
    expect(await rows()).toMatchObject([{ status: "visible" }]);
  });
});
