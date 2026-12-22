import { describe, expect, it, vi } from "vitest";
import { chunk, mapLimit } from "@/lib/async/collections";
import { isRetryableStatus, retryWithBackoff, sleep } from "@/lib/async/retry";
import { createStallGuard } from "@/lib/async/stall";
import { formatFileTimestamp } from "@/lib/format/date";
import { pluralPl } from "@/lib/format/plural";
import { toAsciiSlug } from "@/lib/format/slug";

describe("chunk", () => {
  it("dzieli na części", () => {
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe("mapLimit", () => {
  it("nie przekracza limitu i obsługuje wszystkie elementy", async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await mapLimit([1, 2, 3, 4, 5], 2, async (item) => {
      peak = Math.max(peak, ++active);
      await sleep(1);
      active--;
      done.push(item);
    });
    expect(peak).toBe(2);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("retryWithBackoff i sleep", () => {
  it("nie ponawia błędu, który się nie kwalifikuje", async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async () => {
          calls++;
          throw new Error("stop");
        },
        { delaysMs: [0, 0], shouldRetry: () => false },
      ),
    ).rejects.toThrow("stop");
    expect(calls).toBe(1);
  });

  it("sleep przerywa się sygnałem", async () => {
    const controller = new AbortController();
    const waiting = sleep(10_000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("isRetryableStatus i strażnik postępu", () => {
  it("ponawia tylko błędy przejściowe", () => {
    expect([0, 408, 429, 500, 503].every(isRetryableStatus)).toBe(true);
    expect([400, 403, 404, 409].some(isRetryableStatus)).toBe(false);
  });

  it("zgłasza brak postępu po 45 s od ostatniego resetu", () => {
    vi.useFakeTimers();
    const onStall = vi.fn();
    const guard = createStallGuard(onStall);
    vi.advanceTimersByTime(44_000);
    guard.reset();
    vi.advanceTimersByTime(44_000);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    guard.reset();
    guard.clear();
    vi.advanceTimersByTime(60_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("formatowanie", () => {
  it("pluralPl odmienia po polsku", () => {
    const forms = ["plik", "pliki", "plików"] as const;
    expect([1, 3, 5, 12, 22].map((count) => pluralPl(count, forms))).toEqual([
      "plik",
      "pliki",
      "plików",
      "plików",
      "pliki",
    ]);
  });

  it("toAsciiSlug usuwa polskie znaki i przycina", () => {
    expect(toAsciiSlug("Zażółć gęślą!", 40)).toBe("zazolc-gesla");
    expect(toAsciiSlug("ab cd", 3)).toBe("ab");
    expect(toAsciiSlug("!!!", 10)).toBe("");
  });

  it("formatFileTimestamp używa czasu polskiego (zima)", () => {
    expect(formatFileTimestamp(Date.UTC(2028, 0, 1, 23, 30, 9))).toBe(
      "2028-01-02_00-30-09",
    );
  });
});
