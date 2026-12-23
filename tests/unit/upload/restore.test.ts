import { afterEach, describe, expect, it } from "vitest";
import { UploadQueue } from "@/features/upload/queue";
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
  { start = true } = {},
) {
  const vault = createUploadVault(memory.store, { tabId: () => tabId });
  const queue = new UploadQueue<UploadPayload>({
    process: () => new Promise(() => {}),
    isOnline: () => true,
    schedule: () => () => {},
  });
  const restorer = createUploadRestorer({
    eventId: "event",
    token: "nowytoken0",
    queue,
    vault,
    answerMs: 30,
  });
  const stop = start ? restorer.start() : () => {};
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
    await frozen.restorer.releaseLost();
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
    expect(memory.records.size).toBe(1);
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
