import { describe, expect, it } from "vitest";
import type { UploadItem } from "@/features/upload/queue";
import type { UploadPayload } from "@/features/upload/transport";
import { createUploadVault } from "@/features/upload/vault";
import { createMemoryUploadStore } from "../../helpers/memory-upload-store";
import { newUpload, settle } from "../../helpers/uploads";

const WAITS = { attempt: 20, metadata: 20, file: 20, list: 20 };

function setup() {
  const memory = createMemoryUploadStore();
  const vault = createUploadVault(memory.store, {
    tabId: () => "tab",
    waits: WAITS,
  });
  return { memory, vault };
}

const settled = (
  id: string,
  status: UploadItem["status"],
  extra: Partial<UploadItem<UploadPayload>> = {},
) =>
  ({
    id,
    status,
    payload: {},
    ...extra,
  }) as UploadItem<UploadPayload>;

describe("zapis plików", () => {
  it("metadane wszystkich od razu; zawartość: załącznik wpisu, potem od najmniejszych", async () => {
    const { memory, vault } = setup();
    const uploads = [
      newUpload({ name: "duzy", bytes: "x".repeat(30) }),
      newUpload({ name: "maly", bytes: "x" }),
      newUpload({
        name: "wpis",
        bytes: "x".repeat(99),
        wish: { id: "w", guestName: "Ania", body: "Sto lat" },
      }),
      newUpload({ name: "sredni", bytes: "x".repeat(10) }),
    ];
    vault.add(uploads);
    expect(vault.getStates().get(uploads[0].record.id)).toBe("saving");
    await settle();
    expect(memory.log).toEqual(["wpis", "maly", "sredni", "duzy"]);
    for (const { record } of uploads) {
      expect(memory.get(record.id)?.file).toBe("stored");
      expect(vault.getStates().get(record.id)).toBe("saved");
    }
  });

  it("po PUT, przed potwierdzeniem, zapis nie wypada z kolejki", async () => {
    const { memory, vault } = setup();
    const [big, small] = [
      newUpload({ bytes: "x".repeat(20) }),
      newUpload({ name: "b", bytes: "x" }),
    ];
    vault.add([big, small]);
    vault.journal.progress(big.record.id, { mediaId: "m", sent: true });
    expect(vault.getStates().get(big.record.id)).toBe("saving");
    await settle();
    expect(memory.files.has(big.record.id)).toBe(true);
    expect(memory.get(big.record.id)).toMatchObject({
      file: "stored",
      sent: true,
    });
  });

  it("usunięty w kolejce do zapisu nie zostawia śladu", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    vault.add([upload]);
    vault.remove([upload.record.id]);
    await settle();
    expect(memory.files.size).toBe(0);
    expect(memory.live()).toEqual([]);
  });

  it("brak miejsca: praca z pamięci, ponowna próba po zwolnieniu rekordu", async () => {
    const { memory, vault } = setup();
    const done = newUpload();
    vault.add([done]);
    await settle();
    memory.faults.fail.add("putFile");
    const big = newUpload({ name: "film" });
    vault.add([big]);
    await settle();
    expect(vault.getStates().get(big.record.id)).toBe("unsaved");

    memory.faults.fail.clear();
    vault.settle(settled(done.record.id, "done"));
    await settle();
    expect(vault.getStates().get(big.record.id)).toBe("saved");
    expect(memory.files.has(big.record.id)).toBe(true);
    expect(memory.live()).toEqual([big.record.id]);
  });

  it.each(["fail", "hang"] as const)(
    "magazyn, który %s, niczego nie blokuje ani nie rzuca",
    async (fault) => {
      const { memory, vault } = setup();
      for (const name of [
        "list",
        "put",
        "update",
        "putFile",
        "getFile",
        "removeFile",
        "remove",
        "sweep",
      ] as const) {
        memory.faults[fault].add(name);
      }
      const upload = newUpload();
      vault.add([upload]);
      const { id } = upload.record;
      expect(await vault.journal.begin(id)).toBe(true);
      expect(await vault.journal.begin(id)).toBe(true);
      vault.journal.progress(id, { mediaId: "m", sent: false });
      vault.journal.end(id);
      expect(await vault.journal.readCopy(id)).toBeNull();
      expect(await vault.list()).toBeNull();
      expect(await vault.claim(id, "inna", "t")).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(vault.getStates().get(id)).toBe("unsaved");
    },
  );
});

describe("rozliczenie i próby", () => {
  it("odrzucony zostaje bez zawartości, ręczny z komunikatem, zwykły nieudany bez zmian", async () => {
    const { memory, vault } = setup();
    const [a, b, c] = [newUpload(), newUpload(), newUpload()];
    vault.add([a, b, c]);
    await settle();
    vault.settle(settled(a.record.id, "rejected", { message: "Za duży" }));
    vault.settle(
      settled(b.record.id, "failed", { manual: true, message: "Usunięty" }),
    );
    vault.settle(settled(c.record.id, "failed", { manual: false }));
    await settle();
    expect(memory.get(a.record.id)).toMatchObject({
      state: "rejected",
      message: "Za duży",
      file: "none",
    });
    expect(memory.files.has(a.record.id)).toBe(false);
    expect(memory.get(b.record.id)).toMatchObject({ state: "manual" });
    expect(memory.get(c.record.id)).toMatchObject({ state: "waiting" });

    vault.retry(b.record.id);
    await settle();
    expect(memory.get(b.record.id)).toMatchObject({
      state: "waiting",
      interruptions: 0,
    });
  });

  it("nie rusza rekordu pliku, którego zawartość ma inna karta", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    vault.add([upload]);
    vault.settle(
      settled(upload.record.id, "rejected", {
        payload: { unclaimed: true } as UploadPayload,
      }),
    );
    await settle();
    expect(memory.get(upload.record.id)?.state).toBe("waiting");
  });

  it("liczy przerwane próby, a zakończona zeruje; cudzego pliku nie oddaje", async () => {
    const { memory, vault } = setup();
    const [own, taken] = [newUpload(), newUpload({ owner: "inna" })];
    vault.add([own, taken]);
    expect(await vault.journal.begin(own.record.id)).toBe(true);
    expect(memory.get(own.record.id)?.interruptions).toBe(1);
    vault.journal.end(own.record.id);
    await settle();
    expect(memory.get(own.record.id)?.interruptions).toBe(0);
    expect(await vault.journal.begin(taken.record.id)).toBe(false);
    // Brak rekordu (nie zapisał się) nie zatrzymuje wysyłki.
    expect(await vault.journal.begin(crypto.randomUUID())).toBe(true);
  });
});

describe("nieczytelne rekordy", () => {
  it("rekord z nowszej wersji zostaje razem z plikiem do 30 dni", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    const { id, createdAt } = upload.record;
    vault.add([upload]);
    await settle();
    memory.records.set(id, {
      ...(memory.records.get(id) as object),
      state: "paused",
    });
    memory.files.set("sierota", upload.file);

    expect((await vault.list())?.records).toEqual([]);
    vault.sweep(createdAt - 1);
    await settle();
    expect([...memory.records.keys()]).toEqual([id]);
    expect([...memory.files.keys()]).toEqual([id]);

    vault.sweep(createdAt + 1);
    await settle();
    expect(memory.records.size).toBe(0);
    expect(memory.files.size).toBe(0);
  });

  it("zmiana rekordu zachowuje pola, których ta wersja nie zna", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    const { id } = upload.record;
    vault.add([upload]);
    await settle();
    memory.records.set(id, {
      ...(memory.records.get(id) as object),
      fromFuture: 1,
    });
    await vault.journal.begin(id);
    expect(memory.records.get(id)).toMatchObject({
      fromFuture: 1,
      interruptions: 1,
    });
  });
});

describe("usunięty rekord", () => {
  it("zostawia ślad bez zawartości, którego zmiany nie ruszają", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    const { id } = upload.record;
    vault.add([upload]);
    await settle();
    vault.remove([id]);
    vault.journal.progress(id, { mediaId: "m", sent: true });
    vault.retry(id);
    await settle();
    expect(memory.records.get(id)).toEqual({
      id,
      removed: true,
      createdAt: expect.any(Number),
    });
    expect(memory.files.size).toBe(0);
    expect(await vault.list()).toEqual({
      records: [],
      removed: new Set([id]),
      deletions: [],
    });

    // Zawartość zapisana mimo śladu (inna karta) nie przetrwa sprzątania.
    memory.files.set(id, upload.file);
    vault.sweep(Date.now() - 1000);
    await settle();
    expect(memory.files.size).toBe(0);
    expect(memory.records.size).toBe(1);
    vault.sweep(Date.now() + 1000);
    await settle();
    expect(memory.records.size).toBe(0);
  });

  it("bez daty dostaje ją przy sprzątaniu, a potem znika", async () => {
    const { memory, vault } = setup();
    memory.records.set("zepsuty", { id: "zepsuty" });
    vault.sweep(Date.now() - 1000);
    await settle();
    expect(memory.records.get("zepsuty")).toMatchObject({
      createdAt: expect.any(Number),
    });
    vault.sweep(Date.now() + 1000);
    await settle();
    expect(memory.records.size).toBe(0);
  });

  it("wyczyszczony magazyn to nie usunięcie", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    vault.add([upload]);
    await settle();
    memory.records.clear();
    memory.files.clear();
    expect(await vault.journal.begin(upload.record.id)).toBe(true);
  });

  it("usunięty gdzie indziej nie jest wysyłany; nigdy niezapisany tak", async () => {
    const { memory, vault } = setup();
    const upload = newUpload();
    vault.add([upload]);
    await settle();
    await memory.store.remove([upload.record.id]);
    expect(await vault.journal.begin(upload.record.id)).toBe(false);
    expect(await vault.journal.begin(crypto.randomUUID())).toBe(true);
  });
});

describe("załącznik formularza", () => {
  it("wraca po przeładowaniu; po wysłaniu wpisu należy już do kolejki", async () => {
    const { memory, vault } = setup();
    const upload = newUpload({ state: "form" });
    const { id } = upload.record;
    vault.hold(upload);
    await settle();

    const reloaded = createUploadVault(memory.store, { waits: WAITS });
    expect(await reloaded.heldAttachment(id)).toMatchObject({
      sending: false,
      file: upload.file,
    });
    reloaded.add([
      { ...upload, record: { ...upload.record, state: "waiting" } },
    ]);
    await settle();
    expect(memory.log).toHaveLength(1);
    expect(memory.get(id)).toMatchObject({ state: "waiting", file: "stored" });
    expect((await reloaded.heldAttachment(id)).sending).toBe(true);
  });

  it("z zamkniętej karty: nieudany zapis opisu nie odbiera pliku", async () => {
    const { memory, vault } = setup();
    const upload = newUpload({ owner: "martwa", state: "form" });
    const { id } = upload.record;
    createUploadVault(memory.store).hold(upload);
    await settle();
    expect((await vault.heldAttachment(id)).file).toBe(upload.file);
    await settle();
    expect(memory.get(id)?.owner).toBe("tab");

    // Brak miejsca, a właściciel w magazynie nadal obcy.
    await memory.store.update(id, (record) => ({
      ...record,
      owner: "martwa",
    }));
    memory.faults.fail.add("put");
    const described = vault.add([
      { ...upload, record: { ...upload.record, owner: "tab" } },
    ]);
    expect(await vault.journal.begin(id)).toBe(true);
    expect(await described).toBe(false);
    expect(await vault.journal.begin(id)).toBe(true);
    expect(vault.isForeign(memory.get(id)!)).toBe(false);
  });

  it("zostaje w pamięci, gdy magazyn nie działa", async () => {
    const { memory, vault } = setup();
    memory.faults.fail.add("put").add("list").add("putFile");
    const upload = newUpload({ state: "form" });
    vault.hold(upload);
    await settle();
    expect(await vault.heldAttachment(upload.record.id)).toEqual({
      sending: false,
      file: upload.file,
    });
  });
});
