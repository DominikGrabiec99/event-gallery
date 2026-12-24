import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadError, UploadQueue } from "@/features/upload/queue";
import { createUploadRestorer } from "@/features/upload/restore";
import type { UploadPayload } from "@/features/upload/transport";
import { createUploadVault } from "@/features/upload/vault";
import { createMemoryUploadStore } from "../../helpers/memory-upload-store";
import { newUpload, settle } from "../../helpers/uploads";

const DAY = 24 * 60 * 60 * 1000;
const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((stop) => stop()));

/** Karta z własną kolejką (nic nie kończy się sama) i wspólnym magazynem. */
function openTab(
  memory: ReturnType<typeof createMemoryUploadStore>,
  tabId: string,
  {
    token = "nowytoken0",
    open = true,
    since = 0,
    /** Błąd, który dostaje każda wysyłka; bez niego wysyłka trwa. */
    fail = undefined as UploadError | undefined,
  } = {},
) {
  const vault = createUploadVault(memory.store, { tabId: () => tabId });
  const queue = new UploadQueue<UploadPayload>({
    process: () => (fail ? Promise.reject(fail) : new Promise<void>(() => {})),
    isOnline: () => true,
    schedule: () => () => {},
  });
  const restorer = createUploadRestorer({
    eventId: "event",
    token,
    queue,
    vault,
    canSend: () => open,
    now: () => Date.now() + since,
    answerMs: 30,
  });
  const stop = restorer.start();
  stops.push(stop);
  const names = () => queue.getSnapshot().map((item) => item.name);
  return { vault, queue, restorer, stop, names };
}

async function seed(...uploads: ReturnType<typeof newUpload>[]) {
  const memory = createMemoryUploadStore();
  const writer = createUploadVault(memory.store);
  writer.add(uploads);
  await settle();
  return memory;
}

describe("przejęcie po innej karcie", () => {
  it("po martwej karcie przejmuje pliki i podmienia token", async () => {
    const upload = newUpload({ owner: "martwa" });
    const memory = await seed(upload);
    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    expect(tab.names()).toEqual(["IMG_1.jpg"]);
    expect(memory.get(upload.record.id)).toMatchObject({
      owner: "nowa",
      token: "nowytoken0",
    });
    expect([...tab.restorer.getState().resumed]).toEqual([upload.record.id]);
  });

  it("żywej karcie nie zabiera, a po jej zamknięciu przejmuje", async () => {
    const upload = newUpload({ owner: "a" });
    const memory = await seed(upload);
    const first = openTab(memory, "a");
    await first.restorer.scan();
    const second = openTab(memory, "b");
    await second.restorer.scan();
    expect(second.names()).toEqual([]);
    expect(second.restorer.getState().elsewhere).toBe(1);

    first.stop();
    await second.restorer.scan();
    expect(second.names()).toEqual(["IMG_1.jpg"]);
    expect(second.restorer.getState().elsewhere).toBe(0);
  });

  it("plik wciąż w kolejce, a nowy właściciel zniknął: wraca", async () => {
    const upload = newUpload({ owner: "a" });
    const memory = await seed(upload);
    const tab = openTab(memory, "a");
    await tab.restorer.scan();
    await memory.store.update(upload.record.id, (record) => ({
      ...record,
      owner: "zamknieta",
    }));
    await tab.restorer.scan();
    expect(memory.get(upload.record.id)?.owner).toBe("a");
    expect(tab.names()).toHaveLength(1);
  });

  it("dwie karty naraz: plik trafia dokładnie do jednej", async () => {
    const memory = await seed(newUpload({ owner: "martwa" }));
    const a = openTab(memory, "a");
    const b = openTab(memory, "b");
    await Promise.all([a.restorer.scan(), b.restorer.scan()]);
    await Promise.all([a.restorer.scan(), b.restorer.scan()]);
    expect([...a.names(), ...b.names()]).toEqual(["IMG_1.jpg"]);
  });

  it("karta wracająca z tła porzuca pliki przejęte w międzyczasie", async () => {
    const upload = newUpload({ owner: "stara" });
    const memory = await seed(upload);
    const frozen = openTab(memory, "stara");
    await frozen.restorer.scan();
    expect(frozen.names()).toHaveLength(1);
    await memory.store.update(upload.record.id, (record) => ({
      ...record,
      owner: "nowa",
    }));
    const fresh = openTab(memory, "nowa");
    await frozen.restorer.resume();
    expect(frozen.names()).toEqual([]);
    expect(frozen.restorer.getState().elsewhere).toBe(1);
    await fresh.restorer.scan();
    expect(fresh.names()).toHaveLength(1);
  });

  it("bez zawartości nie odbiera pliku właścicielowi, który może ją mieć", async () => {
    const memory = createMemoryUploadStore();
    memory.faults.fail.add("putFile");
    const lost = newUpload({ owner: "a" });
    const registered = newUpload({ owner: "a", name: "b", mediaId: "m" });
    createUploadVault(memory.store).add([lost, registered]);
    await settle();
    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    expect(tab.queue.getSnapshot()).toMatchObject([
      {
        status: "rejected",
        message: "Nie zdążyliśmy zapisać IMG_1.jpg, dodaj go jeszcze raz.",
      },
      // Zarejestrowany w API: można go jeszcze potwierdzić.
      { status: "preparing", payload: { unclaimed: true } },
    ]);
    expect(memory.get(lost.record.id)?.owner).toBe("a");
    expect(tab.restorer.getState().resumed.size).toBe(1);

    // Właściciel jednak zdążył zapisać: pozycja zmienia się w zwykłą.
    await memory.store.update(lost.record.id, (record) => ({
      ...record,
      file: "stored",
    }));
    await tab.restorer.scan();
    expect(tab.queue.getSnapshot().map((item) => item.status)).toEqual([
      "preparing",
      "preparing",
    ]);
  });
});

describe("żywa, ale wstrzymana karta", () => {
  const hold = (reason: "gone" | "password" | "closed") =>
    new UploadError("x", false, { hold: reason });

  it.each(["gone", "password", "closed"] as const)(
    "%s ustępuje karcie, która może wysyłać, i porzuca pliki",
    async (reason) => {
      const upload = newUpload({ owner: "a", token: "staryklucz" });
      const memory = await seed(upload);
      const held = openTab(memory, "a", { fail: hold(reason) });
      await held.restorer.scan();
      await settle();
      expect(held.queue.isHeld).toBe(true);

      const able = openTab(memory, "b");
      await able.restorer.scan();
      expect(able.names()).toEqual(["IMG_1.jpg"]);
      expect(memory.get(upload.record.id)).toMatchObject({
        owner: "b",
        token: "nowytoken0",
      });
      await vi.waitFor(() => expect(held.names()).toEqual([]));
      // Bez przeciągania z powrotem.
      await held.restorer.scan({ takeProblems: true });
      expect(able.names()).toEqual(["IMG_1.jpg"]);
      expect(held.restorer.getState().elsewhere).toBe(1);
    },
  );

  it("stary link ustępuje nowszej karcie, zanim sam się o tym dowie", async () => {
    const memory = await seed(newUpload({ owner: "a" }));
    const old = openTab(memory, "a", { token: "staryklucz" });
    await old.restorer.scan();
    const fresh = openTab(memory, "b", { since: 1_000 });
    await fresh.restorer.scan();
    expect(fresh.names()).toEqual(["IMG_1.jpg"]);
    // Starsza karta nie zabiera z powrotem.
    await old.restorer.scan({ takeProblems: true });
    expect(fresh.names()).toEqual(["IMG_1.jpg"]);
  });

  it("karta, która sama nie może wysyłać, nikomu nie zabiera", async () => {
    const memory = await seed(newUpload({ owner: "a" }));
    const first = openTab(memory, "a", { open: false });
    await first.restorer.scan();
    const second = openTab(memory, "b", { open: false });
    await second.restorer.scan();
    expect(second.names()).toEqual([]);
    expect(second.restorer.getState().elsewhere).toBe(1);
  });

  it("niezapisanego pliku żywej karty nie pokazuje jako utraconego", async () => {
    const memory = createMemoryUploadStore();
    memory.faults.fail.add("putFile");
    createUploadVault(memory.store).add([newUpload({ owner: "a" })]);
    await settle();
    const held = openTab(memory, "a", { fail: hold("closed") });
    await held.restorer.scan();
    const able = openTab(memory, "b");
    await able.restorer.scan();
    expect(able.names()).toEqual([]);
  });

  it("odrzucone i ręczne: nie są „w innej karcie”, idą do tej, którą widać", async () => {
    const memory = await seed(
      newUpload({ owner: "a", state: "rejected", message: "Za duży" }),
      newUpload({
        owner: "a",
        state: "manual",
        message: "Usunięty",
        name: "b",
      }),
    );
    const first = openTab(memory, "a");
    await first.restorer.scan();
    const second = openTab(memory, "b");
    await second.restorer.scan();
    expect(second.names()).toHaveLength(2);
    expect(second.restorer.getState().elsewhere).toBe(0);
    await vi.waitFor(() => expect(first.names()).toEqual([]));
    // Sprawdzenie w tle ich nie odbiera.
    await first.restorer.scan();
    expect(second.names()).toHaveLength(2);
  });
});

describe.each([
  ["ręczny", new UploadError("Usunięty", false, { manual: true })],
  ["ponad limit", new UploadError("Za duży", false, { limit: {} })],
])("plik %s, którego nie ma w telefonie", (_, error) => {
  async function failed() {
    const memory = createMemoryUploadStore();
    memory.faults.fail.add("putFile");
    const upload = newUpload({ owner: "a" });
    createUploadVault(memory.store).add([upload]);
    await settle();
    // Żywa karta z plikiem w pamięci, której wysyłka go odrzuciła.
    const owner = openTab(memory, "a", { fail: error });
    owner.queue.add([
      {
        id: upload.record.id,
        name: upload.record.name,
        sizeBytes: 1,
        payload: { file: upload.file } as UploadPayload,
      },
    ]);
    await settle();
    owner.vault.settle(owner.queue.getSnapshot()[0]);
    await settle();
    return { memory, owner, id: upload.record.id };
  }

  it("zostaje przy żywej karcie", async () => {
    const { memory, owner, id } = await failed();
    const other = openTab(memory, "b");
    await other.restorer.scan({ takeProblems: true });
    expect(other.names()).toEqual([]);
    expect(memory.get(id)?.owner).toBe("a");
    await owner.restorer.resume();
    expect(owner.queue.getSnapshot()[0].payload.file).not.toBeNull();
  });

  it("po martwej karcie jest tylko do dodania od nowa, bez „Ponów”", async () => {
    const { memory, owner, id } = await failed();
    owner.stop();
    const other = openTab(memory, "b");
    await other.restorer.scan();
    const [item] = other.queue.getSnapshot();
    expect(item).toMatchObject({
      status: "rejected",
      payload: { unclaimed: true },
    });
    expect(item.limit).toBeUndefined();
    expect(memory.get(id)?.owner).toBe("a");
  });
});

describe("wyczyszczony magazyn przy żywej karcie", () => {
  it("pliki z pamięci zostają w kolejce", async () => {
    const memory = await seed(newUpload({ owner: "a" }));
    const tab = openTab(memory, "a");
    await tab.restorer.scan();
    const [{ id }] = tab.queue.getSnapshot();
    expect(tab.vault.getStates().get(id)).toBe("saved");
    memory.records.clear();
    memory.files.clear();
    await tab.restorer.resume();
    expect(tab.names()).toHaveLength(1);
    // Bez obietnicy, że plik poczeka w telefonie.
    expect(tab.vault.getStates().get(id)).toBe("unsaved");
  });
});

describe("licznik innej karty", () => {
  it("nie pokazuje więcej, niż zostało", async () => {
    const [a, b] = [newUpload({ owner: "a" }), newUpload({ owner: "a" })];
    const memory = await seed(a, b);
    const first = openTab(memory, "a");
    await first.restorer.scan();
    const second = openTab(memory, "b");
    await second.restorer.scan();
    expect(second.restorer.getState()).toMatchObject({
      elsewhere: 2,
      elsewhereShrunk: false,
    });
    await memory.store.remove([a.record.id]);
    await second.restorer.scan();
    expect(second.restorer.getState()).toMatchObject({
      elsewhere: 1,
      elsewhereShrunk: true,
    });
  });
});

describe("plik, który zniknął z magazynu", () => {
  it("utracona pozycja znika, gdy właściciel wysłał plik", async () => {
    const memory = createMemoryUploadStore();
    memory.faults.fail.add("putFile");
    const lost = newUpload({ owner: "a" });
    createUploadVault(memory.store).add([lost]);
    await settle();
    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    expect(tab.names()).toHaveLength(1);
    await memory.store.remove([lost.record.id]);
    await tab.restorer.scan();
    expect(tab.names()).toEqual([]);
  });

  it("karta wracająca z tła nie wysyła pliku usuniętego w innej", async () => {
    const upload = newUpload({ owner: "a" });
    const memory = await seed(upload);
    const frozen = openTab(memory, "a");
    await frozen.restorer.scan();
    await memory.store.remove([upload.record.id]);
    await frozen.restorer.resume();
    expect(frozen.names()).toEqual([]);
  });

  it("nieudany odczyt magazynu niczego nie usuwa z kolejki", async () => {
    const memory = await seed(newUpload({ owner: "a" }));
    const tab = openTab(memory, "a");
    await tab.restorer.scan();
    memory.faults.fail.add("list");
    await tab.restorer.resume();
    expect(tab.names()).toHaveLength(1);
  });
});

describe("znacznik zapisu", () => {
  it("plik zapisany bez znacznika (karta ubita) nie jest „utracony”", async () => {
    const upload = newUpload({ owner: "martwa" });
    const memory = await seed(upload);
    await memory.store.update(upload.record.id, (record) => ({
      ...record,
      file: "pending",
    }));
    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    expect(tab.queue.getSnapshot()[0]).toMatchObject({
      payload: { stored: true, unclaimed: false },
    });
    await settle();
    expect(memory.get(upload.record.id)?.file).toBe("stored");
  });
});

describe("odtwarzanie stanów", () => {
  it("odrzucone, ręczne i przerwane nie startują same; formularza nie rusza", async () => {
    const memory = await seed(
      newUpload({ name: "odrzucony", state: "rejected", message: "Za duży" }),
      newUpload({ name: "reczny", state: "manual", message: "Usunięty" }),
      newUpload({ name: "przerywany" }),
      newUpload({ name: "formularz", state: "form" }),
      newUpload({ name: "inne-wydarzenie", eventId: "x" }),
    );
    const interrupted = [...memory.records.values()].find(
      (record) => (record as { name: string }).name === "przerywany",
    ) as { interruptions: number };
    interrupted.interruptions = 3;

    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    expect(
      tab.queue.getSnapshot().map((item) => [item.name, item.status]),
    ).toEqual([
      ["odrzucony", "rejected"],
      ["reczny", "failed"],
      ["przerywany", "failed"],
    ]);
    expect(tab.restorer.getState().resumed.size).toBe(0);
    await settle();
    expect(memory.get(tab.queue.getSnapshot()[2].id)?.state).toBe("manual");
  });

  it("po 30 dniach sprząta także inne wydarzenia", async () => {
    const createdAt = Date.now() - 31 * DAY;
    const memory = await seed(
      newUpload({ createdAt }),
      newUpload({ createdAt, eventId: "x", state: "form" }),
      newUpload({ name: "swiezy", owner: "nowa" }),
    );
    const tab = openTab(memory, "nowa");
    await tab.restorer.scan();
    await settle();
    expect(memory.live()).toHaveLength(1);
    expect(memory.files.size).toBe(1);
    expect(tab.names()).toEqual(["swiezy"]);
  });

  it("zatrzymane przejrzenie (StrictMode) niczego nie przejmuje", async () => {
    const upload = newUpload({ owner: "martwa" });
    const memory = await seed(upload);
    const tab = openTab(memory, "nowa");
    tab.stop();
    await tab.restorer.scan();
    expect(tab.names()).toEqual([]);
    expect(memory.get(upload.record.id)?.owner).toBe("martwa");
  });
});
