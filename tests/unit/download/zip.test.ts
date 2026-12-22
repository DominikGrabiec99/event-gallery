import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchFile } from "@/features/download/fetch-file";
import { createZipStream } from "@/features/download/zip";
import { downloadFile } from "../../helpers/download";
import { listZipEntries } from "../../helpers/zip";

const signal = new AbortController().signal;

const open = (file: { url: string }) =>
  fetchFile(file.url, { signal, read: async (response) => response }).catch(
    () => null,
  );

async function zip(ids: string[]) {
  const stream = await createZipStream(
    ids.map((id) => downloadFile(id)),
    open,
  );
  return listZipEntries(
    new Uint8Array(await new Response(stream).arrayBuffer()),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("createZipStream", () => {
  const stubFetch = () =>
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("brak")
        ? new Response(null, { status: 404 })
        : new Response("abc"),
    );

  it("pakuje pliki, pomijając te, których nie da się pobrać", async () => {
    stubFetch();
    expect(await zip(["a", "brak", "b"])).toEqual([
      { name: "a.jpg", size: 3 },
      { name: "b.jpg", size: 3 },
    ]);
  });

  it("nie tworzy pustej paczki", async () => {
    stubFetch();
    await expect(zip(["brak"])).rejects.toThrow("Brak plików");
  });
});
