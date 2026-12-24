import { describe, expect, it, vi } from "vitest";
import { downloadSequentially } from "@/features/download/anchor";
import { downloadFile } from "../../helpers/download";

const files = [downloadFile("a"), downloadFile("b")];

describe("downloadSequentially", () => {
  it("pobiera po kolei z przerwą", async () => {
    const trigger = vi.fn();
    const wait = vi.fn(async () => {});
    const saved: string[] = [];
    await downloadSequentially(files, {
      signal: new AbortController().signal,
      onSaved: (id) => saved.push(id),
      trigger,
      wait,
    });
    expect(trigger.mock.calls).toEqual([
      ["/files/a", "a.jpg"],
      ["/files/b", "b.jpg"],
    ]);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(saved).toEqual(["a", "b"]);
  });

  it("bierze świeży link, a usunięty plik pomija", async () => {
    const trigger = vi.fn();
    const saved: string[] = [];
    await downloadSequentially(files, {
      signal: new AbortController().signal,
      onSaved: (id) => saved.push(id),
      resolveUrl: async (file) => (file.id === "a" ? null : "/fresh"),
      trigger,
      wait: async () => {},
    });
    expect(trigger.mock.calls).toEqual([["/fresh", "b.jpg"]]);
    expect(saved).toEqual(["b"]);
  });

  it("anulowanie przerywa kolejkę", async () => {
    const controller = new AbortController();
    const trigger = vi.fn(() => controller.abort());
    await expect(
      downloadSequentially(files, {
        signal: controller.signal,
        onSaved: () => {},
        trigger,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(trigger).toHaveBeenCalledTimes(1);
  });
});
