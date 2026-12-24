import { ApiClientError, apiPostJson } from "@/lib/api/client";
import { isRetryableStatus } from "@/lib/async/retry";
import { createStallGuard } from "@/lib/async/stall";
import { getGuestName } from "@/lib/guest/identity";
import type { UploadTarget } from "@/lib/storage/types";
import {
  checkMediaFile,
  isFileLimitError,
  mediaKind,
  type MediaMime,
  type UploadTargetsResponse,
} from "@/lib/validation/media";
import type { UploadRecord } from "@/lib/validation/upload-record";
import type { LimitsStore } from "./limits-store";
import { inspectMedia, type MediaInfo } from "./media-info";
import {
  UPLOAD_FAILED_MESSAGE,
  UploadError,
  type HoldReason,
  type ProcessContext,
  type UploadItem,
} from "./queue";

/** Stan pliku w kolejce; procesor dopisuje tu postęp rozmowy z API. */
export type UploadPayload = {
  /** null = odtworzony po przeładowaniu, czytany z telefonu przy wysyłce. */
  file: File | null;
  /** null = nieobsługiwany format (plik odrzucony już przy dodawaniu). */
  mime: MediaMime | null;
  /** Załącznik wpisu w księdze gości. */
  wish?: UploadRecord["wish"];
  guestId: string;
  guestName: string;
  mediaId?: string;
  /** Oryginał dotarł do storage. */
  sent?: boolean;
  /** Zawartość jest zapisana w telefonie. */
  stored?: boolean;
  /**
   * Zawartość przepadła przed zapisem: można najwyżej potwierdzić wysłany
   * plik. Rekord zostaje przy swojej karcie, bo ona może go jeszcze mieć.
   */
  unclaimed?: boolean;
};

/** Zapis postępu pliku poza pamięcią karty; żadna metoda nie rzuca. */
export type UploadJournal = {
  /** Początek próby; false = plik przejęła inna karta. */
  begin(id: string): Promise<boolean>;
  /** Próba zakończona (dobrze albo źle), a nie przerwana. */
  end(id: string): void;
  progress(
    id: string,
    state: { mediaId: string | undefined; sent: boolean },
  ): void;
  readCopy(id: string): Promise<File | null>;
  /** Zawartości nie dało się odczytać; zwraca, który to raz z rzędu. */
  unreadable(id: string): Promise<number>;
};

export function lostFileMessage(name: string): string {
  return `Nie zdążyliśmy zapisać ${name}, dodaj go jeszcze raz.`;
}

const UNREADABLE_MESSAGE = "Nie da się odczytać pliku, dodaj go ponownie.";
/**
 * Pojedynczy błąd odczytu nic nie znaczy (np. WebKit przerywa odczyt przy
 * zamykaniu strony), więc „nieczytelny” orzekamy dopiero po kilku z rzędu.
 */
const MAX_READ_FAILURES = 5;
const DELETED_MESSAGE =
  "Tego pliku nie ma już w galerii. Ponów, jeśli chcesz go dodać.";

/** Udział etapów w pasku postępu: rejestracja / oryginał / potwierdzenie. */
const PROGRESS = { registered: 0.05, uploaded: 0.95 } as const;
const NETWORK_ERROR = "Brak połączenia. Wyślemy plik, gdy internet wróci.";
/** Żądania API bez odpowiedzi przerywamy, żeby nie blokowały slotu kolejki. */
const API_TIMEOUT_MS = 30_000;

/** Jak wszędzie, plus 409: serwer nie widzi jeszcze całego pliku. */
function isRetryableUpload(status: number): boolean {
  return status === 409 || isRetryableStatus(status);
}

const HOLDS: Record<string, HoldReason> = {
  PASSWORD_REQUIRED: "password",
  UPLOAD_CLOSED: "closed",
  EVENT_NOT_FOUND: "gone",
};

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
      // Odpowiedź bez kodu to nie nasze API (np. strona logowania Wi-Fi).
      !error.code || isRetryableUpload(error.status),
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
    super(message, retryable, { hold: code ? HOLDS[code] : undefined });
  }
}

/**
 * PUT pliku prosto do storage. XHR, bo fetch nie raportuje postępu wysyłania;
 * strażnik przerywa wysyłkę, która utknęła (brak postępu przez 45 s). Każdą
 * porażkę ponawiamy: nowa rejestracja daje świeży adres.
 */
function putWithProgress(
  target: UploadTarget,
  body: Blob,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const request = new XMLHttpRequest();
    const stall = createStallGuard(() => request.abort());
    const abort = () => request.abort();
    const finish = () => {
      stall.clear();
      signal.removeEventListener("abort", abort);
    };
    const fail = (message: string) => {
      finish();
      reject(new UploadError(message, true));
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
      if (request.status < 200 || request.status >= 300) {
        return fail(UPLOAD_FAILED_MESSAGE);
      }
      finish();
      resolve();
    };
    request.onerror = () => fail(NETWORK_ERROR);
    request.onabort = () => fail(NETWORK_ERROR);
    signal.addEventListener("abort", abort, { once: true });
    request.send(body);
  });
}

/** Czy przeglądarka nadal umie czytać plik (uchwyt potrafi przestać działać). */
async function isReadable(file: File): Promise<boolean> {
  try {
    await file.slice(0, 1).arrayBuffer();
    await file.slice(-1).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wysyłka jednego pliku: miniatura i walidacja w przeglądarce → rejestracja
 * w API → miniatura i oryginał prosto do storage → potwierdzenie w API.
 * Gdy API już zna plik (ponowienie, przeładowanie strony), najpierw próbujemy
 * samego potwierdzenia; rejestracja z `clientUploadId` nie robi duplikatów.
 */
export function createUploadProcessor(options: {
  token: string;
  /** Organizator może zmienić limity w trakcie. */
  limits: Pick<LimitsStore, "check" | "refresh">;
  journal: UploadJournal;
}) {
  const { journal } = options;
  const inspected = new WeakMap<File, Promise<MediaInfo>>();
  const apiBase = `/api/e/${options.token}/uploads`;

  function remember(
    item: UploadItem<UploadPayload>,
    mediaId: string | undefined,
    sent = false,
  ) {
    Object.assign(item.payload, { mediaId, sent });
    // Rekordu innej karty nie zmieniamy.
    if (!item.payload.unclaimed) journal.progress(item.id, { mediaId, sent });
  }

  const complete = (item: UploadItem<UploadPayload>, mediaId: string) =>
    apiPost(`${apiBase}/${mediaId}/complete`, {
      guestId: item.payload.guestId,
    });

  /** false = potwierdzenie nie wystarczy, trzeba wysłać plik. */
  async function confirm(
    item: UploadItem<UploadPayload>,
    mediaId: string,
  ): Promise<boolean> {
    try {
      await complete(item, mediaId);
      return true;
    } catch (error) {
      if (!(error instanceof UploadApiError)) throw error;
      if (error.code === "UPLOAD_INCOMPLETE") {
        remember(item, undefined);
        return false;
      }
      if (error.code !== "MEDIA_NOT_FOUND") throw error;
      const { sent } = item.payload;
      remember(item, undefined);
      // Wysłany i zniknął: ktoś go usunął, więc nie przywracamy go sami.
      if (sent) {
        throw new UploadError(DELETED_MESSAGE, false, { manual: true });
      }
      return false;
    }
  }

  /** Plik z pamięci karty, a gdy go brak albo nie da się czytać: z telefonu. */
  async function readableFile(item: UploadItem<UploadPayload>): Promise<File> {
    const { file, stored, unclaimed } = item.payload;
    if (file && (await isReadable(file))) return file;
    const copy = unclaimed ? null : await journal.readCopy(item.id);
    if (copy && (await isReadable(copy))) return (item.payload.file = copy);
    if (!file && !stored) {
      throw new UploadError(lostFileMessage(item.name), false);
    }
    // Do tego czasu rekord zostaje „waiting” i nowa strona spróbuje sama.
    // Potem ręcznie, nie „odrzucony”: kopii w telefonie nie kasujemy.
    const persistent = (await journal.unreadable(item.id)) >= MAX_READ_FAILURES;
    throw new UploadError(UNREADABLE_MESSAGE, !persistent, {
      manual: persistent,
    });
  }

  async function send(
    item: UploadItem<UploadPayload>,
    mime: MediaMime,
    context: ProcessContext,
  ): Promise<void> {
    const { signal } = context;
    const { mediaId: knownId, guestId } = item.payload;
    if (knownId) {
      context.onProgress(PROGRESS.uploaded);
      if (await confirm(item, knownId)) return;
      context.onProgress(0);
    }

    const file = await readableFile(item);
    if (!inspected.has(file))
      inspected.set(file, inspectMedia(file, mediaKind(mime)));
    const info = await inspected.get(file)!;
    // Brak miniatury bywa chwilowy (np. mało pamięci): przy ponowieniu
    // próbujemy jeszcze raz.
    if (!info.thumb) inspected.delete(file);
    if (info.thumb && !item.thumbUrl && !signal.aborted) {
      context.setThumbUrl(URL.createObjectURL(info.thumb));
    }

    const refusedByLimit = (message: string) =>
      new UploadError(message, false, {
        limit: { durationS: info.durationS },
      });
    const problem = await options.limits.check((limits) =>
      checkMediaFile(
        { mime, sizeBytes: file.size, durationS: info.durationS },
        limits,
      ),
    );
    if (problem) throw refusedByLimit(problem.message);
    signal.throwIfAborted();

    const targets = await apiPost<UploadTargetsResponse>(apiBase, {
      mime,
      sizeBytes: file.size,
      durationS: info.durationS,
      width: info.width,
      height: info.height,
      guestId,
      guestName: getGuestName() || item.payload.guestName || undefined,
      thumbSizeBytes: info.thumb?.size,
      wishId: item.payload.wish?.id,
      clientUploadId: item.id,
    }).catch((error: unknown) => {
      // Limit obniżono po wczytaniu strony: pobieramy go dla opisów i kolejnych plików.
      if (error instanceof UploadApiError && isFileLimitError(error.code)) {
        void options.limits.refresh();
        throw refusedByLimit(error.message);
      }
      throw error;
    });
    if (targets.done) return;
    signal.throwIfAborted();
    remember(item, targets.mediaId);
    context.onProgress(PROGRESS.registered);

    // Miniatura przed oryginałem: potwierdzenie po przerwaniu nie opublikuje
    // pliku bez niej.
    if (targets.thumb && info.thumb) {
      // Brak miniatury nie blokuje wysyłki — galeria pokaże kafelek zastępczy.
      await putWithProgress(targets.thumb, info.thumb, signal, () => {}).catch(
        () => {},
      );
    }
    await putWithProgress(targets.original, file, signal, (fraction) =>
      context.onProgress(
        PROGRESS.registered +
          fraction * (PROGRESS.uploaded - PROGRESS.registered),
      ),
    );
    remember(item, targets.mediaId, true);
    context.onProgress(PROGRESS.uploaded);
    signal.throwIfAborted();
    await complete(item, targets.mediaId).catch((error: unknown) => {
      // Plik nie dotarł w całości — następna próba wyśle go od nowa.
      if (
        error instanceof UploadApiError &&
        error.code === "UPLOAD_INCOMPLETE"
      ) {
        remember(item, undefined);
      }
      throw error;
    });
  }

  return async function process(
    item: UploadItem<UploadPayload>,
    context: ProcessContext,
  ): Promise<void> {
    const { mime, unclaimed } = item.payload;
    if (!mime) throw new UploadError("Ten format nie jest obsługiwany.", false);
    if (!unclaimed && !(await journal.begin(item.id))) {
      throw new UploadError("", false, { dropped: true });
    }
    try {
      await send(item, mime, context);
    } finally {
      if (!unclaimed) journal.end(item.id);
    }
  };
}
