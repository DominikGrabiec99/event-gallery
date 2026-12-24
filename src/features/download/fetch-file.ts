import { AdminSessionError, sessionFetch } from "@/lib/api/admin-session";
import {
  isRetryableStatus,
  retryWithBackoff,
  type sleep,
} from "@/lib/async/retry";
import { createStallGuard } from "@/lib/async/stall";

const RETRY_DELAYS_MS = [1_000, 3_000] as const;

/** Błąd pobrania pliku; `status` 0 = brak sieci albo przekroczony czas. */
export class FileFetchError extends Error {
  constructor(readonly status: number) {
    super(`Nie udało się pobrać pliku (${status}).`);
    this.name = "FileFetchError";
  }
}

/** Błędy odczytu treści też ponawiamy; 403/404 i wygasłej sesji nie. */
function isRetryable(error: unknown): boolean {
  if (error instanceof AdminSessionError) return false;
  return !(error instanceof FileFetchError) || isRetryableStatus(error.status);
}

/** Serwer odpowiedział, ale treść ma inny rozmiar niż zapisany plik. */
export class FileSizeError extends Error {
  constructor(received: number, expected: number) {
    super(`Zły rozmiar pliku: ${received} zamiast ${expected}.`);
    this.name = "FileSizeError";
  }
}

/**
 * Cały plik w pamięci. Inny rozmiar niż zapisany (ucięta albo pusta odpowiedź,
 * strona HTML z kodem 200) to błąd, który `fetchFile` ponawia.
 */
export async function readWholeFile(
  response: Response,
  sizeBytes: number,
): Promise<Blob> {
  const blob = await response.blob();
  if (blob.size !== sizeBytes) {
    throw new FileSizeError(blob.size, sizeBytes);
  }
  return blob;
}

/** Jedna próba: odpowiedź, której treść pilnuje strażnik braku postępu. */
async function openResponse(
  url: string,
  signal: AbortSignal,
  onBytes?: (bytes: number) => void,
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const stall = createStallGuard(() => controller.abort());
  const done = () => {
    stall.clear();
    signal.removeEventListener("abort", abort);
  };

  let response: Response;
  try {
    signal.throwIfAborted();
    // `no-store`: Chrome potrafi oddać z pamięci odpowiedź dla <img> bez CORS.
    response = await sessionFetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    done();
    signal.throwIfAborted();
    if (error instanceof AdminSessionError) throw error;
    throw new FileFetchError(0);
  }
  if (!response.ok || !response.body) {
    done();
    throw new FileFetchError(response.status);
  }
  const monitor = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, stream) {
      stall.reset();
      onBytes?.(chunk.byteLength);
      stream.enqueue(chunk);
    },
  });
  // `finally` sprząta także po błędzie i anulowaniu strumienia; sam błąd
  // trafia do czytającego przez `monitor.readable`.
  void response.body
    .pipeTo(monitor.writable)
    .catch(() => {})
    .finally(done);
  return new Response(monitor.readable, {
    headers: response.headers,
  });
}

/**
 * Pobiera plik z ponowieniami. `read` decyduje, co obejmuje ponowienie:
 * cały plik (`response.blob()`) albo tylko otwarcie strumienia.
 */
export function fetchFile<T>(
  url: string,
  options: {
    signal: AbortSignal;
    read(response: Response): Promise<T>;
    onBytes?: (bytes: number) => void;
    wait?: typeof sleep;
  },
): Promise<T> {
  const { signal, read, onBytes, wait } = options;
  return retryWithBackoff(
    async () => read(await openResponse(url, signal, onBytes)),
    {
      delaysMs: RETRY_DELAYS_MS,
      shouldRetry: isRetryable,
      signal,
      wait,
    },
  );
}
