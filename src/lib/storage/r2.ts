import { AwsV4Signer } from "aws4fetch";
import type { R2Config } from "@/lib/cloudflare/config";
import { resolveMime } from "@/lib/validation/media";
import { BucketStorage, keyToPath } from "./bucket";
import {
  attachmentHeader,
  DEFAULT_CONTENT_TYPE,
  FILE_CACHE_CONTROL,
  isSafeInlineType,
} from "./content-headers";
import type {
  DownloadOptions,
  StorageAdapter,
  StorageBucket,
  UploadOptions,
  UploadTarget,
} from "./types";

/** Na rozpoczęcie wysyłki; po wygaśnięciu ponowienie dostaje nowy adres. */
const PUT_EXPIRES_S = 15 * 60;
/**
 * Czas podpisu GET zaokrąglamy w dół do tego okna: w jego trakcie plik ma ten
 * sam adres (przeglądarka bierze miniaturę z pamięci).
 */
const GET_SIGNING_WINDOW_MS = 30 * 60 * 1000;
/** Ważność GET od początku okna, więc każdy link działa co najmniej 60 min. */
const GET_EXPIRES_S = 90 * 60;

type Presign = {
  method: "GET" | "PUT";
  signedAt: number;
  expiresS: number;
  headers?: Record<string, string>;
  query?: Record<string, string>;
};

/**
 * Produkcja: przeglądarka wysyła i pobiera pliki prosto z R2 przez podpisane
 * adresy S3. Reszta operacji idzie przez binding.
 */
export class R2PresignedStorageAdapter
  extends BucketStorage
  implements StorageAdapter
{
  /** Klucz podpisu z danego dnia liczymy raz. */
  private readonly signingKeys = new Map<string, ArrayBuffer>();

  constructor(
    bucket: StorageBucket,
    private readonly config: R2Config,
    private readonly now: () => number = Date.now,
  ) {
    super(bucket);
  }

  async createUploadTarget(
    key: string,
    { mime, sizeBytes }: UploadOptions,
  ): Promise<UploadTarget> {
    const url = await this.presign(key, {
      method: "PUT",
      signedAt: this.now(),
      expiresS: PUT_EXPIRES_S,
      headers: {
        "content-type": mime,
        "content-length": String(sizeBytes),
      },
    });
    // Content-Length przeglądarka ustawia sama i nie pozwala go nadpisać.
    return { url, headers: { "content-type": mime } };
  }

  createDownloadUrl(key: string, opts?: DownloadOptions): Promise<string> {
    const name = key.split("/").pop()!;
    const mime = resolveMime({ type: "", name }) ?? DEFAULT_CONTENT_TYPE;
    const filename = opts?.filename ?? (isSafeInlineType(mime) ? null : name);
    const now = this.now();
    return this.presign(key, {
      method: "GET",
      signedAt: now - (now % GET_SIGNING_WINDOW_MS),
      expiresS: GET_EXPIRES_S,
      query: {
        "response-content-type": mime,
        "response-cache-control": FILE_CACHE_CONTROL,
        ...(filename && {
          "response-content-disposition": attachmentHeader(filename),
        }),
      },
    });
  }

  private async presign(
    key: string,
    { method, signedAt, expiresS, headers, query }: Presign,
  ): Promise<string> {
    const { endpoint, bucketName, accessKeyId, secretAccessKey } = this.config;
    const url = new URL(`${endpoint}/${bucketName}/${keyToPath(key)}`);
    for (const [name, value] of Object.entries(query ?? {})) {
      url.searchParams.set(name, value);
    }
    url.searchParams.set("X-Amz-Expires", String(expiresS));
    const signed = await new AwsV4Signer({
      method,
      url: url.toString(),
      headers,
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
      datetime: new Date(signedAt).toISOString().replace(/[:-]|\.\d{3}/g, ""),
      cache: this.signingKeys,
      signQuery: true,
      // Domyślnie aws4fetch pomija content-type i content-length.
      allHeaders: true,
    }).sign();
    // URLSearchParams zapisuje spację jako „+”, a S3 czyta „+” dosłownie.
    return signed.url.toString().replaceAll("+", "%20");
  }
}
