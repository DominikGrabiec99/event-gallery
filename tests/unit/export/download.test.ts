import { afterEach, describe, expect, it, vi } from "vitest";
import { writeZip } from "@/features/download/zip";
import { fetchWishesText, type WishesText } from "@/features/export/api-client";
import { createLinkSource } from "@/features/download/links";
import { DamagedPackError, downloadPack } from "@/features/export/run-pack";
import { AdminSessionError } from "@/lib/api/admin-session";
import { ApiClientError } from "@/lib/api/client";
import type { ExportDownloadFile } from "@/lib/validation/export";
import { downloadFile } from "../../helpers/download";
import { listZipEntries, readZipEntry } from "../../helpers/zip";

const saved = vi.hoisted(() => [] as Blob[]);
vi.mock("@/lib/browser/trigger-download", () => ({
  saveBlob: (blob: Blob) => saved.push(blob),
}));
// Ponowienia bez czekania.
vi.mock("@/lib/async/retry", async (original) => {
  const actual = await original<typeof import("@/lib/async/retry")>();
  return {
    ...actual,
    retryWithBackoff: <T>(
      run: () => Promise<T>,
      options: Parameters<typeof actual.retryWithBackoff>[1],
    ) => actual.retryWithBackoff(run, { ...options, wait: async () => {} }),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  saved.length = 0;
});

const signal = new AbortController().signal;
const zipBytes = async () => new Uint8Array(await saved[0].arrayBuffer());
const names = async () =>
  listZipEntries(await zipBytes()).map((entry) => entry.name);

const exportFile = (
  id: string,
  overrides?: Parameters<typeof downloadFile>[1],
): ExportDownloadFile => ({
  ...downloadFile(id, overrides),
  author: "Ola",
});

/** Linki `/files/<id>?v=<numer żądania>`; id z `gone` są już usunięte. */
function linkRequest(gone: string[] = []) {
  let calls = 0;
  return vi.fn(async (ids: string[]) => {
    calls++;
    return {
      files: ids
        .filter((id) => !gone.includes(id))
        .map((id) => exportFile(id, { url: `/files/${id}?v=${calls}` })),
      missingIds: ids.filter((id) => gone.includes(id)),
    };
  });
}

const stubFetch = (respond: (url: string) => Response | Promise<Response>) => {
  const fetch = vi.fn(async (url: string) => respond(url));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

const options = { signal, onAttempt: () => {}, onBytes: () => {} };

describe("createLinkSource", () => {
  const ids = Array.from({ length: 25 }, (_, index) => `f${index}`);

  it("bierze linki po 20 i ponawia porcję starszą niż 30 min", async () => {
    let time = 0;
    const request = linkRequest();
    const links = createLinkSource({ ids, request, now: () => time });
    await links.resolve("f0");
    await links.resolve("f19");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toEqual(ids.slice(0, 20));

    await links.resolve("f20");
    expect(request.mock.calls[1][0]).toEqual(ids.slice(20));

    time = 30 * 60 * 1000 - 1;
    await links.resolve("f1");
    expect(request).toHaveBeenCalledTimes(2);
    time++;
    expect((await links.resolve("f1"))?.url).toBe("/files/f1?v=3");
  });

  it("po 403 odświeża link raz i ponawia", async () => {
    const fetch = stubFetch((url) =>
      url.endsWith("v=1")
        ? new Response(null, { status: 403 })
        : new Response("abc"),
    );
    const request = linkRequest();
    const links = createLinkSource({ ids: ["a", "b"], request });
    const blob = await links.download("a", options);
    expect(await blob?.text()).toBe("abc");
    expect(request.mock.calls[1][0]).toEqual(["a"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("drugie 403 jest błędem", async () => {
    stubFetch(() => new Response(null, { status: 403 }));
    const request = linkRequest();
    const links = createLinkSource({ ids: ["a"], request });
    await expect(links.download("a", options)).rejects.toMatchObject({
      status: 403,
    });
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("downloadPack", () => {
  const run = (
    ids: string[],
    {
      gone = [] as string[],
      wishes = undefined as (() => Promise<WishesText>) | undefined,
      onBytes = (() => {}) as (bytes: number) => void,
      abort = signal,
      skipFailed = false,
    } = {},
  ) =>
    downloadPack({
      ids,
      links: createLinkSource({ ids, request: linkRequest(gone) }),
      wishesText: wishes,
      name: "a.zip",
      target: null,
      signal: abort,
      skipFailed,
      onBytes,
    });

  const wishes = async () => ({
    blob: new Blob(["\uFEFFwpisy"]),
    stamps: ["skrot"],
  });

  it("pomija usunięte i nieudane, a wpisy dodaje bez zmian bajtów", async () => {
    stubFetch((url) =>
      url.includes("/zly")
        ? new Response(null, { status: 404 })
        : new Response("abc"),
    );
    const result = await run(["a", "zly", "usuniety", "b"], {
      gone: ["usuniety"],
      wishes,
    });
    expect(result).toEqual({
      addedIds: ["a", "b"],
      bytes: 6,
      failures: [
        {
          id: "zly",
          permanent: true,
          damaged: false,
          file: { id: "zly", name: "zly.jpg", author: "Ola" },
        },
      ],
      missingIds: ["usuniety"],
      wishesFailed: false,
      wishesStamps: ["skrot"],
    });
    expect(await names()).toEqual(["a.jpg", "b.jpg", "ksiega-gosci/wpisy.txt"]);
    const text = readZipEntry(await zipBytes(), "ksiega-gosci/wpisy.txt");
    expect([...text.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("nieudany wpisy.txt zapisuje paczkę, ale to zgłasza", async () => {
    stubFetch(() => new Response("abc"));
    const result = await run(["a"], {
      wishes: async () => {
        throw new Error("brak sieci");
      },
    });
    expect(result).toMatchObject({ addedIds: ["a"], wishesFailed: true });
    expect(await names()).toEqual(["a.jpg"]);
  });

  it("nie zapisuje paczki z samymi wpisami, gdy żaden plik się nie pobrał", async () => {
    stubFetch(() => new Response(null, { status: 404 }));
    await expect(run(["a"], { wishes })).rejects.toThrow("Brak plików");
    expect(saved).toEqual([]);
  });

  it.each([
    ["strona HTML z kodem 200", "<!doctype html><title>Logowanie</title>"],
    ["pusta odpowiedź", ""],
    ["ucięta odpowiedź", "ab"],
  ])("%s nie trafia do archiwum", async (_name, body) => {
    const fetch = stubFetch(
      (url) => new Response(url.includes("/zly") ? body : "abc"),
    );
    const result = await run(["a", "zly"]);
    expect(result).toMatchObject({
      addedIds: ["a"],
      failures: [{ id: "zly", damaged: true, permanent: true }],
    });
    expect(await names()).toEqual(["a.jpg"]);
    // Trzy próby złego pliku i jedna dobrego.
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("zły rozmiar mija po ponowieniu", async () => {
    let attempts = 0;
    stubFetch(() => new Response(++attempts > 1 ? "abc" : "a"));
    expect(await run(["a"])).toMatchObject({ addedIds: ["a"] });
  });

  const failing = (bad: string[], status = 500) =>
    stubFetch(
      (url) =>
        new Response("abc", {
          status: bad.some((id) => url.includes(`/${id}?`)) ? status : 200,
        }),
    );

  it("przerywa paczkę po trzech kolejnych błędach sieci", async () => {
    const fetch = failing(["b", "c", "d"]);
    await expect(run(["a", "b", "c", "d", "e"])).rejects.toThrow(
      "problem z połączeniem",
    );
    expect(saved).toEqual([]);
    expect(fetch.mock.calls.some(([url]) => url.includes("/e?"))).toBe(false);
  });

  it("przerywa też, gdy nie da się pobrać linków", async () => {
    stubFetch(() => new Response("abc"));
    const request = vi.fn(async () => {
      throw new ApiClientError("brak sieci", 0);
    });
    const ids = ["a", "b", "c", "d"];
    await expect(
      downloadPack({
        ids,
        links: createLinkSource({ ids, request }),
        name: "a.zip",
        target: null,
        signal,
        onBytes: () => {},
      }),
    ).rejects.toThrow("problem z połączeniem");
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["rozdzielone udanym plikiem", ["b", "c", "e"], 500],
    ["trwałe odmowy (404)", ["b", "c", "d"], 404],
  ])("nie przerywa: błędy %s", async (_name, bad, status) => {
    failing(bad, status);
    const result = await run(["a", "b", "c", "d", "e"]);
    expect(result.failures.map((failure) => failure.id)).toEqual(bad);
  });

  it("sąsiednie uszkodzone pliki nie przerywają paczki", async () => {
    stubFetch((url) => new Response(/\/[bcd]\?/.test(url) ? "x" : "abc"));
    const result = await run(["a", "b", "c", "d", "e"]);
    expect(result.addedIds).toEqual(["a", "e"]);
    expect(result.failures).toHaveLength(3);
  });

  it("same uszkodzone: błąd o uszkodzeniu, a z pomijaniem pusty wynik bez ZIP", async () => {
    stubFetch(() => new Response("x"));
    await expect(run(["a", "b"], { wishes })).rejects.toBeInstanceOf(
      DamagedPackError,
    );
    const skipped = await run(["a", "b"], { wishes, skipFailed: true });
    expect(skipped).toMatchObject({ addedIds: [], wishesStamps: [] });
    expect(skipped.failures.map((failure) => failure.id)).toEqual(["a", "b"]);
    expect(saved).toEqual([]);
  });

  it("z pomijaniem błędy sieci nie przerywają paczki", async () => {
    failing(["a", "b", "c"]);
    const result = await run(["a", "b", "c", "d"], { skipFailed: true });
    expect(result.addedIds).toEqual(["d"]);
    expect(result.failures).toHaveLength(3);
    expect(result.failures[0]).toMatchObject({ permanent: false });
  });

  it("powtórzone nazwy dostają przyrostek", async () => {
    stubFetch(() => new Response("abc"));
    await downloadPack({
      ids: ["a", "b"],
      links: createLinkSource({
        ids: ["a", "b"],
        request: async (ids) => ({
          files: ids.map((id) => exportFile(id, { filename: "x.jpg" })),
          missingIds: [],
        }),
      }),
      name: "a.zip",
      target: null,
      signal,
      onBytes: () => {},
    });
    expect(await names()).toEqual(["x.jpg", "x-2.jpg"]);
  });

  it("wszystkie pliki usunięte to nie błąd", async () => {
    stubFetch(() => new Response("abc"));
    expect(await run(["a"], { gone: ["a"] })).toMatchObject({
      addedIds: [],
      missingIds: ["a"],
    });
  });

  it("postęp po ponowieniu nie liczy bajtów dwa razy", async () => {
    let attempts = 0;
    stubFetch(() => {
      if (++attempts > 1) return new Response("abc");
      let sent = false;
      // Dwa bajty i zerwane połączenie.
      return new Response(
        new ReadableStream({
          pull(controller) {
            if (sent) return controller.error(new Error("zerwane"));
            sent = true;
            controller.enqueue(new TextEncoder().encode("ab"));
          },
        }),
      );
    });
    const progress: number[] = [];
    await run(["a"], { onBytes: (bytes) => progress.push(bytes) });
    expect(attempts).toBe(2);
    expect(progress).toContain(2);
    expect(progress.at(-1)).toBe(3);
    expect(Math.min(...progress)).toBe(0);
    expect(Math.max(...progress)).toBe(3);
  });

  it("anulowanie przerywa i niczego nie zapisuje", async () => {
    const controller = new AbortController();
    stubFetch((url) => {
      if (url.includes("/b")) controller.abort();
      return new Response("abc");
    });
    await expect(
      run(["a", "b", "c"], { abort: controller.signal }),
    ).rejects.toThrow();
    expect(saved).toEqual([]);
  });

  describe("wygasła sesja panelu", () => {
    const expired = () => new AdminSessionError();
    const links = (ids: string[], failFrom: number) => {
      const request = linkRequest();
      let calls = 0;
      return createLinkSource({
        ids,
        request: async (batch) => {
          if (++calls >= failFrom) throw expired();
          return request(batch);
        },
      });
    };

    it.each([false, true])(
      "przy linkach przerywa paczkę (skipFailed=%s): nic straconego ani zapisanego",
      async (skipFailed) => {
        stubFetch(() => new Response(null, { status: 403 }));
        await expect(
          downloadPack({
            // Pierwszy plik: trwała odmowa i sesja przy odnawianiu linku.
            ids: ["a", "b", "c"],
            links: links(["a", "b", "c"], 2),
            name: "a.zip",
            target: null,
            signal,
            skipFailed,
            onBytes: () => {},
          }),
        ).rejects.toBeInstanceOf(AdminSessionError);
        expect(saved).toEqual([]);
      },
    );

    it("po udanych plikach też nie zapisuje paczki", async () => {
      stubFetch((url) =>
        url.includes("/c?")
          ? new Response(null, { status: 403 })
          : new Response("abc"),
      );
      await expect(
        downloadPack({
          ids: ["a", "b", "c"],
          links: links(["a", "b", "c"], 2),
          name: "a.zip",
          target: null,
          signal,
          skipFailed: true,
          onBytes: () => {},
        }),
      ).rejects.toBeInstanceOf(AdminSessionError);
      expect(saved).toEqual([]);
    });

    it.each([false, true])(
      "przy wpisy.txt przerywa paczkę (skipFailed=%s)",
      async (skipFailed) => {
        stubFetch(() => new Response("abc"));
        await expect(
          run(["a"], {
            skipFailed,
            wishes: async () => {
              throw expired();
            },
          }),
        ).rejects.toBeInstanceOf(AdminSessionError);
        expect(saved).toEqual([]);
      },
    );

    it("przy zapisie na dysk przerywa też writable", async () => {
      stubFetch(() => new Response("abc"));
      const aborted = vi.fn();
      const closed = vi.fn();
      const target = {
        createWritable: async () =>
          new WritableStream({ abort: aborted, close: closed }),
      } as unknown as FileSystemFileHandle;
      await expect(
        downloadPack({
          ids: ["a", "b"],
          links: links(["a", "b"], 1),
          name: "a.zip",
          target,
          signal,
          onBytes: () => {},
        }),
      ).rejects.toBeInstanceOf(AdminSessionError);
      expect(aborted).toHaveBeenCalled();
      expect(closed).not.toHaveBeenCalled();
    });
  });
});

describe("writeZip", () => {
  async function* files() {
    yield downloadFile("a");
    yield downloadFile("pominiety");
    yield downloadFile("blad");
  }
  const open = async (file: { id: string }) => {
    if (file.id === "blad") throw new Error("404");
    return file.id === "a" ? new Response("abc") : null;
  };

  it("przyjmuje AsyncIterable i zwraca tylko dodane", async () => {
    const onFailed = vi.fn();
    const added = await writeZip({
      files: files(),
      name: "a.zip",
      target: null,
      signal,
      open,
      onFailed,
    });
    expect(added).toEqual(["a"]);
    expect(onFailed.mock.calls).toEqual([["blad", expect.any(Error)]]);
    expect(await names()).toEqual(["a.jpg"]);
  });

  it("zapisuje do uchwytu, a anulowanie przerywa writable", async () => {
    const controller = new AbortController();
    const sink = { closed: false, aborted: false };
    const target = {
      createWritable: async () =>
        new WritableStream({
          close: () => void (sink.closed = true),
          abort: () => void (sink.aborted = true),
        }),
    } as unknown as FileSystemFileHandle;

    await expect(
      writeZip({
        files: files(),
        name: "a.zip",
        target,
        signal: controller.signal,
        open: async (file) => {
          if (file.id === "a") return new Response("abc");
          controller.abort();
          throw controller.signal.reason;
        },
        onFailed: () => {},
      }),
    ).rejects.toThrow();
    expect(sink).toEqual({ closed: false, aborted: true });
  });
});

describe("fetchWishesText", () => {
  it("zwraca treść i skróty, a strony HTML nie uznaje za spis", async () => {
    let type = "text/plain; charset=utf-8";
    stubFetch(
      () =>
        new Response("spis", {
          headers: { "content-type": type, "x-wishes-stamps": "a,b" },
        }),
    );
    const wishes = await fetchWishesText("e", false, signal);
    expect(wishes.stamps).toEqual(["a", "b"]);
    expect(await wishes.blob.text()).toBe("spis");

    type = "text/html";
    await expect(fetchWishesText("e", false, signal)).rejects.toThrow(
      "To nie jest spis",
    );
  });
});
