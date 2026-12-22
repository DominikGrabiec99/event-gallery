import { describe, expect, it, vi } from "vitest";
import { createSharer, shareFiles } from "@/features/download/share";

const files = [new File(["a"], "a.jpg", { type: "image/jpeg" })];

const target = (share: () => Promise<void>, canShare = true) => ({
  share: vi.fn(share),
  canShare: () => canShare,
});

const rejecting = (name: string) =>
  target(() => Promise.reject(new DOMException("x", name)));

describe("shareFiles", () => {
  it("wywołuje share synchronicznie", async () => {
    const nav = target(async () => {});
    const result = shareFiles(files, nav);
    expect(nav.share).toHaveBeenCalledWith({ files });
    await expect(result).resolves.toBe("saved");
  });

  it.each([
    ["AbortError", "cancelled"],
    ["NotAllowedError", "needs-gesture"],
    ["DataError", "unsupported"],
    ["InvalidStateError", "busy"],
  ])("%s → %s", async (name, expected) => {
    await expect(shareFiles(files, rejecting(name))).resolves.toBe(expected);
  });

  it("canShare = false → unsupported, bez wywołania share", async () => {
    const nav = target(async () => {}, false);
    await expect(shareFiles(files, nav)).resolves.toBe("unsupported");
    expect(nav.share).not.toHaveBeenCalled();
  });
});

describe("createSharer", () => {
  it("ignoruje drugie tapnięcie, dopóki arkusz jest otwarty", async () => {
    let close = () => {};
    const nav = target(() => new Promise<void>((resolve) => (close = resolve)));
    const share = createSharer();
    const first = share(files, nav);
    expect(share(files, nav)).toBeNull();
    expect(nav.share).toHaveBeenCalledTimes(1);
    close();
    await expect(first).resolves.toBe("saved");
    expect(share(files, nav)).not.toBeNull();
  });
});
