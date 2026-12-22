import type { ApiErrorBody } from "@/lib/api/errors";
import { getGuestId, getGuestName } from "@/lib/guest/identity";
import type { UploadTarget } from "@/lib/storage/types";
import {
  checkMediaFile,
  mediaKind,
  type MediaMime,
  type UploadTargetsResponse,
} from "@/lib/validation/media";
import { inspectMedia, type MediaInfo } from "./media-info";
import {
  UPLOAD_FAILED_MESSAGE,
  UploadError,
  type ProcessContext,
  type UploadItem,
} from "./queue";

export type UploadPayload = {
  file: File;
  /** null = nieobsługiwany format (plik odrzucony już przy dodawaniu). */
  mime: MediaMime | null;
};

/** Udział etapów w pasku postępu: rejestracja / oryginał / potwierdzenie. */
const PROGRESS = { registered: 0.05, uploaded: 0.95 } as const;
const NETWORK_ERROR = "Brak połączenia. Wyślemy plik, gdy internet wróci.";
/** Żądania API bez odpowiedzi przerywamy, żeby nie blokowały slotu kolejki. */
const API_TIMEOUT_MS = 30_000;
/** Wysyłka pliku jest przerywana, gdy przez tyle czasu nie przybył żaden bajt. */
const STALL_TIMEOUT_MS = 45_000;

/** Statusy, przy których warto ponowić automatycznie (sieć, przeciążenie, limit). */
function isRetryableStatus(status: number): boolean {
  return (
    status === 0 ||
    status === 408 ||
    status === 409 ||
    status === 429 ||
    status >= 500
  );
}

class ApiRequestError extends UploadError {
  constructor(
    message: string,
    retryable: boolean,
    readonly code?: string,
  ) {
    super(message, retryable);
  }
}

async function apiPost<T>(url: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new UploadError(NETWORK_ERROR, true);
  }
  if (response.ok) return (await response.json()) as T;

  const error = (await response
    .json()
    .catch(() => null)) as ApiErrorBody | null;
  throw new ApiRequestError(
    error?.error.message ?? UPLOAD_FAILED_MESSAGE,
    isRetryableStatus(response.status),
    error?.error.code,
  );
}

/**
 * PUT pliku prosto do storage. XHR, bo fetch nie raportuje postępu wysyłania;
 * strażnik przerywa wysyłkę, która utknęła (brak postępu przez 45 s).
 */
function putWithProgress(
  target: UploadTarget,
  body: Blob,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stallTimer = setTimeout(() => request.abort(), STALL_TIMEOUT_MS);
    const resetStallTimer = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => request.abort(), STALL_TIMEOUT_MS);
    };
    const fail = (retryable: boolean) => {
      clearTimeout(stallTimer);
      reject(
        new UploadError(
          retryable ? NETWORK_ERROR : UPLOAD_FAILED_MESSAGE,
          retryable,
        ),
      );
    };

    request.open("PUT", target.url);
    for (const [name, value] of Object.entries(target.headers)) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => {
      resetStallTimer();
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      clearTimeout(stallTimer);
      if (request.status >= 200 && request.status < 300) resolve();
      else fail(isRetryableStatus(request.status));
    };
    request.onerror = () => fail(true);
    request.onabort = () => fail(true);
    request.send(body);
  });
}

/**
 * Wysyłka jednego pliku: miniatura i walidacja w przeglądarce → rejestracja
 * w API → oryginał i miniatura prosto do storage → potwierdzenie w API.
 * Gdy plik już dotarł, a zginęła tylko odpowiedź potwierdzenia, ponowienie
 * powtarza samo potwierdzenie (bez drugiej kopii pliku w galerii).
 */
export function createUploadProcessor(options: {
  token: string;
  maxVideoSeconds: number;
}) {
  const inspected = new WeakMap<File, Promise<MediaInfo>>();
  const uploadedMediaIds = new WeakMap<File, string>();
  const apiBase = `/api/e/${options.token}/uploads`;

  async function complete(file: File, mediaId: string): Promise<void> {
    try {
      await apiPost(`${apiBase}/${mediaId}/complete`, {
        guestId: getGuestId(),
      });
      uploadedMediaIds.delete(file);
    } catch (error) {
      // Plik nie dotarł w całości — następna próba wyśle go od nowa.
      if (
        error instanceof ApiRequestError &&
        error.code === "UPLOAD_INCOMPLETE"
      ) {
        uploadedMediaIds.delete(file);
      }
      throw error;
    }
  }

  return async function process(
    item: UploadItem<UploadPayload>,
    context: ProcessContext,
  ): Promise<void> {
    const { file, mime } = item.payload;
    if (!mime) throw new UploadError("Ten format nie jest obsługiwany.", false);

    const pendingMediaId = uploadedMediaIds.get(file);
    if (pendingMediaId) {
      context.onProgress(PROGRESS.uploaded);
      return complete(file, pendingMediaId);
    }

    if (!inspected.has(file))
      inspected.set(file, inspectMedia(file, mediaKind(mime)));
    const info = await inspected.get(file)!;
    if (info.thumb && !item.thumbUrl) {
      context.setThumbUrl(URL.createObjectURL(info.thumb));
    }

    const problem = checkMediaFile(
      { mime, sizeBytes: file.size, durationS: info.durationS },
      { maxVideoSeconds: options.maxVideoSeconds },
    );
    if (problem) throw new UploadError(problem.message, false);

    const targets = await apiPost<UploadTargetsResponse>(apiBase, {
      mime,
      sizeBytes: file.size,
      durationS: info.durationS,
      width: info.width,
      height: info.height,
      guestId: getGuestId(),
      guestName: getGuestName() || undefined,
      thumbSizeBytes: info.thumb?.size,
    });
    context.onProgress(PROGRESS.registered);

    await putWithProgress(targets.original, file, (fraction) =>
      context.onProgress(
        PROGRESS.registered +
          fraction * (PROGRESS.uploaded - PROGRESS.registered),
      ),
    );
    if (targets.thumb && info.thumb) {
      // Brak miniatury nie blokuje wysyłki — galeria pokaże kafelek zastępczy.
      await putWithProgress(targets.thumb, info.thumb, () => {}).catch(
        () => {},
      );
    }
    uploadedMediaIds.set(file, targets.mediaId);
    context.onProgress(PROGRESS.uploaded);
    await complete(file, targets.mediaId);
  };
}
