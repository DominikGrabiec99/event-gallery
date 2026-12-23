import { ApiClientError, apiPostJson } from "@/lib/api/client";
import { isRetryableStatus } from "@/lib/async/retry";
import { createStallGuard } from "@/lib/async/stall";
import { getGuestId, getGuestName } from "@/lib/guest/identity";
import type { UploadTarget } from "@/lib/storage/types";
import {
  checkMediaFile,
  isFileLimitError,
  mediaKind,
  type MediaMime,
  type UploadTargetsResponse,
} from "@/lib/validation/media";
import type { LimitsStore } from "./limits-store";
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
  /** Załącznik wpisu w księdze gości. */
  wishId?: string;
};

/** Udział etapów w pasku postępu: rejestracja / oryginał / potwierdzenie. */
const PROGRESS = { registered: 0.05, uploaded: 0.95 } as const;
const NETWORK_ERROR = "Brak połączenia. Wyślemy plik, gdy internet wróci.";
/** Żądania API bez odpowiedzi przerywamy, żeby nie blokowały slotu kolejki. */
const API_TIMEOUT_MS = 30_000;

/** Jak wszędzie, plus 409: serwer nie widzi jeszcze całego pliku. */
function isRetryableUpload(status: number): boolean {
  return status === 409 || isRetryableStatus(status);
}

/** Wywołanie API wysyłki; błędy mapowane na UploadError (czy ponawiać). */
async function apiPost<T>(url: string, body: unknown): Promise<T> {
  try {
    return await apiPostJson<T>(url, body, {
      fallbackMessage: UPLOAD_FAILED_MESSAGE,
      timeoutMs: API_TIMEOUT_MS,
    });
  } catch (error) {
    if (!(error instanceof ApiClientError)) throw error;
    throw new UploadApiError(
      error.status === 0 ? NETWORK_ERROR : error.message,
      isRetryableUpload(error.status),
      error.code,
    );
  }
}

class UploadApiError extends UploadError {
  constructor(
    message: string,
    retryable: boolean,
    readonly code?: string,
  ) {
    super(message, retryable, code === "PASSWORD_REQUIRED");
  }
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
    const stall = createStallGuard(() => request.abort());
    const fail = (retryable: boolean) => {
      stall.clear();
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
      stall.reset();
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      stall.clear();
      if (request.status >= 200 && request.status < 300) resolve();
      else fail(isRetryableUpload(request.status));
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
  /** Organizator może zmienić limity w trakcie. */
  limits: Pick<LimitsStore, "check" | "refresh">;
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
        error instanceof UploadApiError &&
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

    const problem = await options.limits.check((limits) =>
      checkMediaFile(
        { mime, sizeBytes: file.size, durationS: info.durationS },
        limits,
      ),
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
      wishId: item.payload.wishId,
    }).catch((error: unknown) => {
      // Limit obniżono po wczytaniu strony: pobieramy go dla opisów i kolejnych plików.
      if (error instanceof UploadApiError && isFileLimitError(error.code)) {
        void options.limits.refresh();
      }
      throw error;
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
