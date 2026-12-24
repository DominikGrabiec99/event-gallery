import { AwsV4Signer } from "aws4fetch";
import { describe, expect, it } from "vitest";
import { R2PresignedStorageAdapter } from "@/lib/storage/r2";
import { MemoryBucket } from "../../helpers/memory-bucket";
import { verifyPresigned } from "../../helpers/sigv4";

const credentials = { accessKeyId: "key", secretAccessKey: "secret" };
const config = {
  endpoint: "https://account.eu.r2.cloudflarestorage.com",
  bucketName: "media",
  ...credentials,
};
const MINUTE = 60_000;
const NOW = Date.UTC(2028, 5, 17, 19, 10, 0);
const KEY = "events/e1/originals/m1.jpg";

const storage = (now = NOW) =>
  new R2PresignedStorageAdapter(new MemoryBucket(), config, () => now);

const put = () =>
  storage().createUploadTarget(KEY, { mime: "image/jpeg", sizeBytes: 1234 });

const verifyPut = (
  url: string,
  headers: Record<string, string> = {},
  now = NOW,
) =>
  verifyPresigned(
    {
      method: "PUT",
      url,
      headers: new Headers({
        "content-type": "image/jpeg",
        "content-length": "1234",
        ...headers,
      }),
    },
    credentials,
    now,
  );

const verifyGet = (url: string, now = NOW) =>
  verifyPresigned(
    { method: "GET", url, headers: new Headers() },
    credentials,
    now,
  );

/** Przykład z dokumentacji AWS (query string authentication). */
describe("wektor AWS dla presigned GET", () => {
  const aws = {
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  };
  const signature =
    "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404";

  it("aws4fetch liczy ten podpis, a weryfikator go przyjmuje", async () => {
    const { url } = await new AwsV4Signer({
      url: "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Expires=86400",
      ...aws,
      service: "s3",
      region: "us-east-1",
      datetime: "20130524T000000Z",
      signQuery: true,
      allHeaders: true,
    }).sign();
    expect(url.searchParams.get("X-Amz-Signature")).toBe(signature);
    expect(
      verifyPresigned(
        { method: "GET", url: url.toString(), headers: new Headers() },
        aws,
        Date.UTC(2013, 4, 24, 1),
      ),
    ).toBeNull();
  });
});

describe("presigned PUT", () => {
  it("podpisuje typ i długość, ważny 15 min", async () => {
    const { url } = await put();
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      `${config.endpoint}/media/${KEY}`,
    );
    expect(parsed.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host",
    );
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(verifyPut(url)).toBeNull();
    expect(verifyPut(url, {}, NOW + 14 * MINUTE)).toBeNull();
    expect(verifyPut(url, {}, NOW + 15 * MINUTE)).toBe("expired");
  });

  it("odrzuca inny typ, długość, klucz i metodę", async () => {
    const { url } = await put();
    expect(verifyPut(url, { "content-type": "text/html" })).toBe("signature");
    expect(verifyPut(url, { "content-length": "1235" })).toBe("signature");
    expect(verifyPut(url.replace("m1.jpg", "m2.jpg"))).toBe("signature");
    expect(verifyGet(url)).toBe("signature");
  });
});

describe("presigned GET", () => {
  const download = async (now: number, key = KEY, filename?: string) =>
    new URL(await storage(now).createDownloadUrl(key, { filename }));

  it("ma ten sam adres w oknie 30 min, a każdy działa co najmniej 60 min", async () => {
    const start = Date.UTC(2028, 5, 17, 19, 0, 0);
    const first = await download(start);
    const last = await download(start + 30 * MINUTE - 1);
    const next = await download(start + 30 * MINUTE);
    expect(last.href).toBe(first.href);
    expect(next.href).not.toBe(first.href);
    expect(verifyGet(last.href, start + 90 * MINUTE - 1)).toBeNull();
    expect(verifyGet(last.href, start + 90 * MINUTE)).toBe("expired");
  });

  it("ustala typ z rozszerzenia klucza i cache", async () => {
    const url = await download(NOW, "events/e1/originals/m1.mov");
    expect(url.searchParams.get("response-content-type")).toBe(
      "video/quicktime",
    );
    expect(url.searchParams.get("response-cache-control")).toBe(
      "private, max-age=3600",
    );
    expect(url.searchParams.has("response-content-disposition")).toBe(false);
    expect(verifyGet(url.href)).toBeNull();
  });

  it("z nazwą wymusza pobranie, także ze znakami specjalnymi", async () => {
    const url = await download(NOW, KEY, "Zośka (1) + 'tort'.jpg");
    expect(url.searchParams.get("response-content-disposition")).toContain(
      "attachment; filename=",
    );
    expect(url.href).not.toContain("+");
    expect(verifyGet(url.href)).toBeNull();
  });

  it("nieznane rozszerzenie to octet-stream do pobrania", async () => {
    const url = await download(NOW, "events/e1/originals/m1.html");
    expect(url.searchParams.get("response-content-type")).toBe(
      "application/octet-stream",
    );
    expect(url.searchParams.get("response-content-disposition")).toContain(
      'filename="m1.html"',
    );
  });

  it("odrzuca zmieniony klucz i parametry odpowiedzi", async () => {
    const { href } = await download(NOW);
    expect(verifyGet(href.replace("m1.jpg", "m2.jpg"))).toBe("signature");
    expect(verifyGet(href.replace("image%2Fjpeg", "text%2Fhtml"))).toBe(
      "signature",
    );
  });
});
