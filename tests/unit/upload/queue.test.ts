import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isUnsent,
  UploadError,
  UploadQueue,
  type ProcessContext,
  type UploadItem,
} from "@/features/upload/queue";

type Payload = { name: string };

/** Kontroler wysyłek: każde wywołanie process czeka, aż test je rozstrzygnie. */
function createHarness(
  options: {
    concurrency?: number;
    online?: boolean;
    canFinish?: (item: UploadItem<Payload>) => boolean;
  } = {},
) {
  const settled: string[] = [];
  let online = options.online ?? true;
  const calls: {
    item: UploadItem<Payload>;
    context: ProcessContext;
    resolve: () => void;
    reject: (error: unknown) => void;
  }[] = [];
  const queue = new UploadQueue<Payload>({
    process: (item, context) =>
      new Promise<void>((resolve, reject) =>
        calls.push({ item, context, resolve, reject }),
      ),
    isOnline: () => online,
    schedule: (callback, delay) => {
      const timer = setTimeout(callback, delay);
      return () => clearTimeout(timer);
    },
    concurrency: options.concurrency ?? 3,
    backoffMs: [1_000, 3_000],
    canFinish: options.canFinish,
    onSettled: (item) => settled.push(`${item.name}:${item.status}`),
  });
  const add = (...names: string[]) =>
    queue.add(
      names.map((name) => ({ name, sizeBytes: 10, payload: { name } })),
    );
  const statuses = () => queue.getSnapshot().map((item) => item.status);
  const setOnline = (value: boolean) => {
    online = value;
    queue.setOnline(value);
  };
  return { queue, calls, add, statuses, setOnline, settled };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("UploadQueue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("wysyła najwyżej 3 pliki naraz i dobiera kolejne po zakończeniu", async () => {
    const { calls, add, statuses } = createHarness();
    add("a", "b", "c", "d", "e");
    expect(calls).toHaveLength(3);
    expect(statuses()).toEqual([
      "preparing",
      "preparing",
      "preparing",
      "queued",
      "queued",
    ]);

    calls[0].resolve();
    await flush();
    expect(calls).toHaveLength(4);
    expect(statuses()[0]).toBe("done");
  });

  it("raportuje postęp i przechodzi w stan uploading", async () => {
    const { calls, add, queue } = createHarness();
    add("a");
    calls[0].context.onProgress(0.42);
    expect(queue.getSnapshot()[0]).toMatchObject({
      status: "uploading",
      progress: 0.42,
    });
  });

  it("ponawia błędy sieci z narastającym odstępem, potem oznacza jako failed", async () => {
    const { calls, add, statuses } = createHarness();
    add("a");

    calls[0].reject(new UploadError("Sieć", true));
    await flush();
    expect(statuses()).toEqual(["retrying"]);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);

    calls[1].reject(new UploadError("Sieć", true));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toHaveLength(3);

    calls[2].reject(new UploadError("Sieć", true));
    await flush();
    expect(statuses()).toEqual(["failed"]);
  });

  it("ręczne ponowienie po failed zaczyna od nowa", async () => {
    const { calls, add, queue, statuses } = createHarness();
    add("a");
    for (let i = 0; i < 3; i++) {
      calls[i].reject(new UploadError("Sieć", true));
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(statuses()).toEqual(["failed"]);

    queue.retry(queue.getSnapshot()[0].id);
    expect(calls).toHaveLength(4);
    calls[3].resolve();
    await flush();
    expect(statuses()).toEqual(["done"]);
  });

  it("błędy, których nie da się naprawić ponowieniem, kończą się od razu jako rejected", async () => {
    const { calls, add, queue } = createHarness();
    add("a");
    calls[0].reject(new UploadError("Film jest za długi (maks. 60 s).", false));
    await flush();
    expect(queue.getSnapshot()[0]).toMatchObject({
      status: "rejected",
      message: "Film jest za długi (maks. 60 s).",
    });
  });

  it("nieznany wyjątek traktuje jak błąd do ponowienia", async () => {
    const { calls, add, statuses } = createHarness();
    add("a");
    calls[0].reject(new Error("boom"));
    await flush();
    expect(statuses()).toEqual(["retrying"]);
  });

  it("bez internetu czeka i wznawia po powrocie sieci, nie zużywając prób", async () => {
    const { calls, add, statuses, setOnline } = createHarness({
      online: false,
    });
    add("a", "b");
    expect(statuses()).toEqual(["offline", "offline"]);
    expect(calls).toHaveLength(0);

    setOnline(true);
    expect(calls).toHaveLength(2);

    setOnline(false);
    calls[0].reject(new UploadError("Sieć", true));
    await flush();
    expect(statuses()[0]).toBe("offline");

    setOnline(true);
    await flush();
    expect(calls).toHaveLength(3);
    expect(calls[2].item.attempts).toBe(0);
  });

  it("pliki odrzucone przy dodawaniu nie są wysyłane i można je usunąć", () => {
    const { calls, queue } = createHarness();
    queue.add([
      {
        name: "x.txt",
        sizeBytes: 1,
        payload: { name: "x" },
        rejectMessage: "Zły format",
      },
    ]);
    expect(calls).toHaveLength(0);
    const [item] = queue.getSnapshot();
    expect(item).toMatchObject({ status: "rejected", message: "Zły format" });

    queue.remove(item.id);
    expect(queue.getSnapshot()).toHaveLength(0);
  });

  it("powiadamia subskrybentów i daje nową tablicę przy każdej zmianie", () => {
    const { add, queue } = createHarness();
    const listener = vi.fn();
    queue.subscribe(listener);
    const before = queue.getSnapshot();
    add("a");
    expect(listener).toHaveBeenCalled();
    expect(queue.getSnapshot()).not.toBe(before);
  });

  it("po 401 czeka na hasło bez ponowień i wysyła po unlock()", async () => {
    const { queue, calls, add, statuses, setOnline } = createHarness({
      concurrency: 1,
    });
    add("a", "b");
    calls[0].reject(
      new UploadError("Wymagane hasło", false, { hold: "password" }),
    );
    await flush();
    add("c");
    setOnline(false);
    setOnline(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(statuses()).toEqual(["locked", "locked", "locked"]);
    expect(calls).toHaveLength(1);

    queue.unlock();
    expect(calls).toHaveLength(2);
    expect(statuses()).toEqual(["preparing", "queued", "queued"]);
    expect(queue.getSnapshot()[0].attempts).toBe(0);
  });

  it("401 z próby sprzed unlock() nie blokuje kolejki ponownie", async () => {
    const { queue, calls, add, statuses } = createHarness({ concurrency: 2 });
    add("a", "b");
    calls[0].reject(
      new UploadError("Wymagane hasło", false, { hold: "password" }),
    );
    await flush();
    queue.unlock();
    // „b” wysłane przed odblokowaniem dostaje odpowiedź dopiero teraz.
    calls[1].reject(
      new UploadError("Wymagane hasło", false, { hold: "password" }),
    );
    await flush();
    expect(statuses()).toEqual(["preparing", "preparing"]);
    expect(calls).toHaveLength(4);
    // 401 z nowej próby znów wstrzymuje kolejkę.
    calls[3].reject(
      new UploadError("Wymagane hasło", false, { hold: "password" }),
    );
    await flush();
    add("c");
    expect(statuses()).toEqual(["preparing", "locked", "locked"]);
  });

  it("resume() bez blokady nie uznaje późniejszego 401 za spóźnione", async () => {
    const { queue, calls, add, statuses } = createHarness();
    add("a");
    queue.resume();
    calls[0].reject(
      new UploadError("Wymagane hasło", false, { hold: "password" }),
    );
    await flush();
    expect(statuses()).toEqual(["locked"]);
    queue.resume();
    expect(statuses()).toEqual(["preparing"]);
  });
});

describe("UploadQueue: wstrzymania, usuwanie, odtwarzanie", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    ["closed", "closed"],
    ["gone", "gone"],
    ["password", "locked"],
  ] as const)(
    "%s wstrzymuje pliki zamiast je odrzucać",
    async (hold, status) => {
      const { calls, add, statuses, queue } = createHarness({ concurrency: 1 });
      add("a", "b");
      calls[0].reject(new UploadError("Odmowa", false, { hold }));
      await flush();
      add("c");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(statuses()).toEqual([status, status, status]);
      expect(calls).toHaveLength(1);

      queue.unlock();
      expect(statuses()).toEqual(["preparing", "queued", "queued"]);
    },
  );

  it("przy zamkniętym dodawaniu kończy pliki, które API już zna", async () => {
    const { calls, add, statuses } = createHarness({
      concurrency: 1,
      canFinish: (item) => item.name === "c",
    });
    add("a", "b", "c");
    calls[0].reject(new UploadError("Zamknięte", false, { hold: "closed" }));
    await flush();
    expect(statuses()).toEqual(["closed", "closed", "preparing"]);
    // Odmowa rejestracji takiego pliku nie robi pętli.
    calls[1].reject(new UploadError("Zamknięte", false, { hold: "closed" }));
    await flush();
    expect(statuses()).toEqual(["closed", "closed", "closed"]);
    expect(calls).toHaveLength(2);
  });

  it("reopen() działa tylko przy zamkniętym dodawaniu", async () => {
    const { calls, add, statuses, queue } = createHarness();
    add("a");
    calls[0].reject(new UploadError("Hasło", false, { hold: "password" }));
    await flush();
    queue.reopen();
    expect(statuses()).toEqual(["locked"]);
  });

  it("remove() przerywa trwającą wysyłkę i zwalnia miejsce", async () => {
    const { calls, add, queue, settled } = createHarness({ concurrency: 1 });
    add("a", "b");
    queue.remove(queue.getSnapshot()[0].id);
    expect(calls[0].context.signal.aborted).toBe(true);
    expect(calls).toHaveLength(2);
    calls[0].reject(new UploadError("Sieć", true));
    await flush();
    expect(queue.getSnapshot().map((item) => item.name)).toEqual(["b"]);
    expect(settled).toEqual([]);
  });

  it("zgłasza rozliczone pliki, a oddane innej karcie znikają po cichu", async () => {
    const { calls, add, queue, settled } = createHarness({ concurrency: 4 });
    add("a", "b", "c", "d");
    calls[0].resolve();
    calls[1].reject(new UploadError("Zły", false));
    calls[2].reject(new UploadError("Nie ma", false, { manual: true }));
    calls[3].reject(new UploadError("", false, { dropped: true }));
    await flush();
    expect(settled).toEqual(["a:done", "b:rejected", "c:failed"]);
    expect(queue.getSnapshot()).toHaveLength(3);
    expect(queue.getSnapshot()[2]).toMatchObject({ manual: true });
  });

  it("przyjmuje własne id raz, a wpis do ręcznego „Ponów” nie startuje sam", () => {
    const { calls, queue, statuses } = createHarness();
    const entry = {
      id: "x",
      name: "x",
      sizeBytes: 1,
      payload: { name: "x" },
      manualMessage: "Przerwane",
    };
    queue.add([entry]);
    queue.add([entry]);
    expect(statuses()).toEqual(["failed"]);
    expect(calls).toHaveLength(0);
    queue.retry("x");
    expect(calls).toHaveLength(1);
  });
});

describe("isUnsent", () => {
  it.each([
    ["queued", true],
    ["uploading", true],
    ["locked", true],
    ["failed", true],
    ["rejected", false],
    ["done", false],
  ] as const)("%s: %s", (status, expected) => {
    expect(isUnsent({ status } as UploadItem)).toBe(expected);
  });
});
