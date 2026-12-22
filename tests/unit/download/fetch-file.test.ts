import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchFile, FileFetchError } from "@/features/download/fetch-file";

const wait = vi.fn(async () => {});

function mockFetch(...statuses: number[]) {
  const fetchMock = vi.fn(async () => {
    const status = statuses.shift() ?? 200;
    if (status === 0) throw new TypeError("offline");
    return new Response("abc", { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const run = (onBytes?: (bytes: number) => void) =>
  fetchFile("/plik", {
    signal: new AbortController().signal,
    read: (response) => response.text(),
    onBytes,
    wait,
  });

afterEach(() => {
  vi.unstubAllGlobals();
  wait.mockClear();
});

describe("fetchFile", () => {
  it("ponawia po braku sieci i błędzie serwera", async () => {
    const fetchMock = mockFetch(0, 503);
    const bytes: number[] = [];
    await expect(run((size) => bytes.push(size))).resolves.toBe("abc");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      1000, 3000,
    ]);
    expect(bytes).toEqual([3]);
  });

  it("poddaje się po dwóch ponowieniach", async () => {
    const fetchMock = mockFetch(500, 429, 408);
    await expect(run()).rejects.toEqual(new FileFetchError(408));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([403, 404])("nie ponawia %i", async (status) => {
    const fetchMock = mockFetch(status);
    await expect(run()).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("anulowany nie pobiera", async () => {
    const fetchMock = mockFetch();
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchFile("/plik", {
        signal: controller.signal,
        read: (response) => response.text(),
        wait,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
