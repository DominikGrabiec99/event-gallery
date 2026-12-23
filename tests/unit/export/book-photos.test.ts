import { describe, expect, it, vi } from "vitest";
import {
  bookProgress,
  preparePhoto,
  type PhotoState,
  type PhotoTools,
} from "@/features/export/book-photos";

const photo = {
  kind: "photo" as const,
  url: "/original",
  thumbUrl: "/thumb",
  sizeBytes: 5,
};

/** `decodable` = adresy, które przeglądarka umie zdekodować. */
function tools(decodable: string[], broken: string[] = []) {
  return {
    download: vi.fn<PhotoTools["download"]>(async (url) => {
      if (broken.includes(url)) throw new Error("sieć");
      return new Blob([url]);
    }),
    shrink: async (blob: Blob) =>
      decodable.includes(await blob.text()) ? blob : null,
  };
}

const text = async (result: Awaited<ReturnType<typeof preparePhoto>>) =>
  result.status === "ready" ? result.blob.text() : result.status;
const lowQuality = (result: Awaited<ReturnType<typeof preparePhoto>>) =>
  result.status === "ready" && result.lowQuality;

describe("preparePhoto", () => {
  it("bierze oryginał i sprawdza jego rozmiar", async () => {
    const deps = tools(["/original", "/thumb"]);
    const result = await preparePhoto(photo, deps);
    expect(await text(result)).toBe("/original");
    expect(lowQuality(result)).toBe(false);
    expect(deps.download.mock.calls).toEqual([["/original", 5]]);
  });

  it("miniatura zamiast zdjęcia jest oznaczona jako słaba jakość", async () => {
    const result = await preparePhoto(photo, tools(["/thumb"]));
    expect(await text(result)).toBe("/thumb");
    expect(lowQuality(result)).toBe(true);
  });

  it("bez miniatury zostaje ramka, a nie błąd", async () => {
    const result = await preparePhoto({ ...photo, thumbUrl: null }, tools([]));
    expect(result.status).toBe("unavailable");
  });

  it("film: tylko miniatura, nigdy oryginał", async () => {
    const deps = tools(["/thumb"]);
    const video = { ...photo, kind: "video" as const };
    const result = await preparePhoto(video, deps);
    expect(await text(result)).toBe("/thumb");
    expect(lowQuality(result)).toBe(false);
    expect(deps.download.mock.calls).toEqual([["/thumb", null]]);
    expect(
      (await preparePhoto({ ...video, thumbUrl: null }, deps)).status,
    ).toBe("unavailable");
  });

  it("nieudane pobranie to błąd (bez cichej miniatury), ponowienie go naprawia", async () => {
    const failing = tools(["/original", "/thumb"], ["/original"]);
    expect((await preparePhoto(photo, failing)).status).toBe("failed");
    expect(failing.download).toHaveBeenCalledOnce();
    const retried = await preparePhoto(photo, tools(["/original"]));
    expect(retried.status).toBe("ready");
  });

  it("zepsuta miniatura to błąd", async () => {
    expect((await preparePhoto(photo, tools([]))).status).toBe("failed");
  });
});

describe("bookProgress", () => {
  const files = [
    { id: "a", kind: "photo" as const },
    { id: "b", kind: "photo" as const },
    { id: "c", kind: "photo" as const },
    { id: "v", kind: "video" as const },
  ];
  const ready = (lowQuality = false): PhotoState => ({
    status: "ready",
    src: "x",
    lowQuality,
  });

  it("obraz liczy się dopiero po zdekodowaniu; filmy osobno", () => {
    const progress = bookProgress(files, {
      a: ready(),
      b: { status: "loaded", src: "b", lowQuality: false },
      c: { status: "failed" },
    });
    expect(progress.photos).toMatchObject({ total: 3, done: 1, pending: 1 });
    expect(progress.videos).toMatchObject({ total: 1, done: 0, pending: 1 });
    expect(progress).toMatchObject({
      pending: 2,
      failed: ["c"],
      clean: false,
    });
  });

  it("miniatura i pusta ramka nie dają kompletu", () => {
    const progress = bookProgress(files, {
      a: ready(),
      b: ready(true),
      c: { status: "unavailable" },
      v: ready(),
    });
    expect(progress.photos).toMatchObject({
      done: 1,
      lowQuality: ["b"],
      unavailable: ["c"],
    });
    expect(progress).toMatchObject({ pending: 0, failed: [], clean: false });
  });

  it("komplet: wszystko w pełnej jakości; bez plików od razu", () => {
    const all = Object.fromEntries(files.map((file) => [file.id, ready()]));
    expect(bookProgress(files, all).clean).toBe(true);
    expect(bookProgress([], {})).toMatchObject({ pending: 0, clean: true });
  });
});
