import { afterEach, describe, expect, it, vi } from "vitest";
import { FileFetchError } from "@/features/download/fetch-file";
import { createLinkSource } from "@/features/download/links";
import { triggerDownload } from "@/lib/browser/trigger-download";
import { downloadFile } from "../../helpers/download";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const MINUTE = 60_000;

function source() {
  const clock = { now: 0 };
  let calls = 0;
  const request = vi.fn(async (ids: string[]) => {
    calls++;
    return {
      files: ids.map((id) => downloadFile(id, { url: `/${id}?v=${calls}` })),
      missingIds: [] as string[],
    };
  });
  const links = createLinkSource({
    ids: ["a", "b"],
    request,
    now: () => clock.now,
  });
  return { clock, request, links };
}

describe("createLinkSource", () => {
  it("używa linków podanych z góry, dopóki są młode", async () => {
    const { links, clock, request } = source();
    links.seed([downloadFile("a", { url: "/seed" })], 0);
    clock.now = 30 * MINUTE - 1;
    expect((await links.resolve("a"))?.url).toBe("/seed");
    expect(request).not.toHaveBeenCalled();
    clock.now = 30 * MINUTE;
    expect((await links.resolve("a"))?.url).toBe("/a?v=1");
  });

  /** `fails` = błąd pierwszej próby, `age` = ile minęło w jej trakcie. */
  async function attempt(fails: unknown, age: number) {
    const { links, clock, request } = source();
    const urls: string[] = [];
    const result = links.withLink("a", async (file) => {
      urls.push(file.url);
      if (urls.length > 1) return "ok";
      clock.now = age;
      throw fails;
    });
    return { result, urls, request };
  }

  it.each([
    ["403 od razu", 403, 0],
    ["błąd sieci po 30 min", 0, 30 * MINUTE],
  ])("odnawia link: %s", async (_name, status, age) => {
    const { result, urls } = await attempt(new FileFetchError(status), age);
    await expect(result).resolves.toBe("ok");
    expect(urls).toEqual(["/a?v=1", "/a?v=2"]);
  });

  it.each([
    ["błąd sieci przy świeżym linku", new FileFetchError(0), 0],
    ["404", new FileFetchError(404), 60 * MINUTE],
    ["inny błąd", new Error("dysk"), 60 * MINUTE],
  ])("nie odnawia: %s", async (_name, error, age) => {
    const { result, request } = await attempt(error, age);
    await expect(result).rejects.toBe(error);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("triggerDownload", () => {
  function browser() {
    const link = { click: vi.fn(), href: "", download: "" };
    const frame = { hidden: false, src: "", remove: vi.fn() };
    const appendChild = vi.fn();
    vi.stubGlobal("location", new URL("https://app.example/e/x/gallery"));
    vi.stubGlobal("document", {
      createElement: (tag: string) => (tag === "a" ? link : frame),
      body: { appendChild },
    });
    return { link, frame, appendChild };
  }

  it.each([
    ["własna domena", "/api/dev-storage/a.jpg"],
    ["kod QR z pamięci", "data:image/png;base64,AAAA"],
    ["Blob", "blob:https://app.example/1"],
  ])("%s: <a download>", (_name, url) => {
    const { link, appendChild } = browser();
    triggerDownload(url, "a.jpg");
    expect(link).toMatchObject({ download: "a.jpg" });
    expect(link.click).toHaveBeenCalled();
    expect(appendChild).not.toHaveBeenCalled();
  });

  it("obca domena: ukryta ramka, usuwana później", () => {
    vi.useFakeTimers();
    const { link, frame, appendChild } = browser();
    triggerDownload("https://r2.example/a.jpg?X-Amz-Signature=1", "a.jpg");
    expect(frame).toMatchObject({
      hidden: true,
      src: "https://r2.example/a.jpg?X-Amz-Signature=1",
    });
    expect(appendChild).toHaveBeenCalledWith(frame);
    expect(link.click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10 * MINUTE);
    expect(frame.remove).toHaveBeenCalled();
  });
});
