import { beforeEach, describe, expect, it } from "vitest";
import {
  handleDevStorageGet,
  handleDevStoragePut,
} from "@/lib/storage/dev-storage-handlers";
import { MemoryBucket } from "../../helpers/memory-bucket";

const BASE = "http://localhost/api/dev-storage";
const KEY = ["events", "e1", "originals", "m1.jpg"];

function putRequest(body: BodyInit, contentType = "image/jpeg") {
  return new Request(`${BASE}/${KEY.join("/")}`, {
    method: "PUT",
    body,
    headers: { "content-type": contentType },
  });
}

describe("dev-storage handlers", () => {
  let bucket: MemoryBucket;

  beforeEach(() => {
    bucket = new MemoryBucket();
  });

  it("zapisuje plik i zwraca go z typem MIME", async () => {
    const put = await handleDevStoragePut(bucket, KEY, putRequest("hello"));
    expect(put.status).toBe(200);

    const get = await handleDevStorageGet(
      bucket,
      KEY,
      new Request(`${BASE}/${KEY.join("/")}`),
    );
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toBe("image/jpeg");
    expect(get.headers.get("content-length")).toBe("5");
    await expect(get.text()).resolves.toBe("hello");
  });

  it("ustawia Content-Disposition przy parametrze download", async () => {
    await handleDevStoragePut(bucket, KEY, putRequest("x"));

    const get = await handleDevStorageGet(
      bucket,
      KEY,
      new Request(`${BASE}/${KEY.join("/")}?download=zdj%C4%99cie.jpg`),
    );

    expect(get.headers.get("content-disposition")).toBe(
      "attachment; filename=\"zdj_cie.jpg\"; filename*=UTF-8''zdj%C4%99cie.jpg",
    );
  });

  it("wymusza pobranie dla typów innych niż zdjęcia i filmy (np. HTML, SVG)", async () => {
    for (const type of ["text/html", "image/svg+xml"]) {
      await handleDevStoragePut(bucket, KEY, putRequest("<p>x</p>", type));
      const get = await handleDevStorageGet(
        bucket,
        KEY,
        new Request(`${BASE}/${KEY.join("/")}`),
      );
      expect(get.headers.get("x-content-type-options")).toBe("nosniff");
      expect(get.headers.get("content-disposition")).toMatch(/^attachment;/);
    }
  });

  it("zdjęcia wyświetla inline", async () => {
    await handleDevStoragePut(bucket, KEY, putRequest("x"));
    const get = await handleDevStorageGet(
      bucket,
      KEY,
      new Request(`${BASE}/${KEY.join("/")}`),
    );
    expect(get.headers.get("content-disposition")).toBeNull();
  });

  it("odrzuca plik ponad limit na podstawie content-length", async () => {
    const put = await handleDevStoragePut(
      bucket,
      KEY,
      new Request(`${BASE}/${KEY.join("/")}`, {
        method: "PUT",
        body: "x",
        headers: { "content-length": String(300 * 1024 * 1024) },
      }),
    );
    expect(put.status).toBe(413);
    expect(bucket.objects.size).toBe(0);
  });

  it("zwraca 404 dla brakującego pliku", async () => {
    const get = await handleDevStorageGet(
      bucket,
      ["missing.jpg"],
      new Request(`${BASE}/missing.jpg`),
    );
    expect(get.status).toBe(404);
    await expect(get.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("odrzuca klucz z '..'", async () => {
    const put = await handleDevStoragePut(
      bucket,
      ["events", "..", "secret"],
      putRequest("x"),
    );
    expect(put.status).toBe(400);
    expect(bucket.objects.size).toBe(0);
  });

  it("odrzuca pusty plik", async () => {
    const put = await handleDevStoragePut(bucket, KEY, putRequest(""));
    expect(put.status).toBe(400);
    await expect(put.json()).resolves.toMatchObject({
      error: { code: "EMPTY_FILE" },
    });
  });

  it("zwraca 404, gdy lokalny storage jest wyłączony", async () => {
    const put = await handleDevStoragePut(null, KEY, putRequest("x"));
    const get = await handleDevStorageGet(
      null,
      KEY,
      new Request(`${BASE}/${KEY.join("/")}`),
    );
    expect(put.status).toBe(404);
    expect(get.status).toBe(404);
  });
});
