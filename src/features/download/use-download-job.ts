"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { mapLimit } from "@/lib/async/collections";
import { ApiClientError, errorMessage } from "@/lib/api/client";
import { getGuestId } from "@/lib/guest/identity";
import { useBeforeUnloadWarning } from "@/lib/hooks/use-before-unload-warning";
import type { DownloadFile, DownloadResponse } from "@/lib/validation/download";
import type { DownloadLimits } from "@/lib/validation/limits";
import { downloadSequentially } from "./anchor";
import { requestDownloadFiles } from "./api-client";
import type { DownloadMode } from "./capabilities";
import { fetchFile } from "./fetch-file";
import { zipArchiveName } from "./filename";
import {
  downloadJobReducer,
  INITIAL_JOB,
  packFiles,
  packIds,
  summarizeJob,
} from "./job";
import { createLinkSource, type LinkSource } from "./links";
import { packLimits } from "./packs";
import { createSharer } from "./share";
import { pickSaveTarget, writeZip } from "./zip";

const SHARE_CONCURRENCY = 3;
/** Co ile pobranych bajtów odświeżamy pasek postępu ZIP. */
const PROGRESS_STEP_BYTES = 256 * 1024;
const LIST_FAILED = "Nie udało się przygotować plików do pobrania.";
const ZIP_FAILED = "Nie udało się utworzyć paczki ZIP. Spróbuj ponownie.";
const SHARE_FALLBACK =
  "Tego zestawu nie da się zapisać naraz — pobierzemy pliki po kolei.";
const DOWNLOAD_FAILED = "Nie udało się pobrać plików.";
const NEEDS_GESTURE = "Naciśnij „Zapisz” jeszcze raz.";

/** Przebieg pobierania zaznaczonych plików; zamknięcie (odmontowanie) anuluje wszystko. */
export function useDownloadJob({
  token,
  eventSlug,
  mediaIds,
  preferredMode,
}: {
  token: string;
  eventSlug: string;
  mediaIds: string[];
  preferredMode: DownloadMode;
}) {
  // Jeden plik na komputerze pobieramy wprost, bez pakowania w ZIP.
  const [mode, setMode] = useState<DownloadMode>(
    preferredMode === "zip" && mediaIds.length === 1 ? "anchor" : preferredMode,
  );
  const [ids] = useState(mediaIds);
  const [job, dispatch] = useReducer(downloadJobReducer, INITIAL_JOB);
  const [attempt, setAttempt] = useState(0);
  const abortRef = useRef<AbortController>(null);
  /** Pliki przygotowane do udostępnienia (w pamięci). */
  const prepared = useRef(new Map<string, File>());
  /** Aktualny tryb dla efektu pobierającego listę (bez ponownego uruchamiania). */
  const modeRef = useRef(mode);
  /** Linki do plików; wygasające odnawia przed użyciem i po odmowie. */
  const linksRef = useRef<LinkSource<DownloadFile>>(null);
  /** Limity paczek z ostatniej odpowiedzi serwera. */
  const limitsRef = useRef<DownloadLimits>(null);
  const [sharer] = useState(createSharer);
  const [sharing, setSharing] = useState(false);
  useBeforeUnloadWarning(job.stage === "working");

  const signal = () => abortRef.current!.signal;

  const request = useCallback(
    async (fileIds: string[]): Promise<DownloadResponse> => {
      const issuedAt = Date.now();
      const result = await requestDownloadFiles(token, fileIds, getGuestId());
      linksRef.current!.seed(result.files, issuedAt);
      limitsRef.current = result.limits;
      return result;
    },
    [token],
  );

  /** Pliki, które zniknęły z galerii w trakcie pobierania. */
  const dropGone = useCallback((gone: string[]) => {
    if (gone.length) {
      dispatch({ type: "refreshed", files: [], missingIds: gone });
    }
  }, []);

  const runAnchor = useCallback(
    async (files: DownloadFile[], abort: AbortSignal) => {
      dispatch({ type: "work" });
      const gone: string[] = [];
      try {
        await downloadSequentially(files, {
          signal: abort,
          resolveUrl: async (file) => {
            const link = await linksRef.current!.resolve(file.id);
            if (!link) gone.push(file.id);
            return link?.url ?? null;
          },
          onSaved: (id) =>
            dispatch({ type: "mark", ids: [id], state: "saved" }),
        });
        dispatch({ type: "advance" });
        dropGone(gone);
      } catch (error) {
        // Przerwane przez gościa (zamknięcie okna) — nie ma czego pokazywać.
        if (abort.aborted || (error as Error).name === "AbortError") return;
        dispatch({ type: "fail", message: DOWNLOAD_FAILED, retryable: true });
      }
    },
    [dropGone],
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    linksRef.current = createLinkSource({
      ids,
      request: (fileIds) => requestDownloadFiles(token, fileIds, getGuestId()),
    });
    void (async () => {
      dispatch({ type: "request" });
      try {
        const { files, missingIds, limits } = await request(ids);
        if (controller.signal.aborted) return;
        dispatch({
          type: "listed",
          files,
          missing: missingIds.length,
          limits: packLimits(modeRef.current, limits),
        });
        if (modeRef.current === "anchor" && files.length === 1) {
          await runAnchor(files, controller.signal);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        dispatch({
          type: "fail",
          message: errorMessage(error, LIST_FAILED),
          // Wyłączone pobieranie i inne odmowy nie miną po ponowieniu.
          retryable: !(error instanceof ApiClientError && error.status === 403),
        });
      }
    })();
    return () => controller.abort();
  }, [token, ids, attempt, request, runAnchor]);

  /** Świeże linki przed ponowieniem; null, gdy się nie udało. */
  async function refresh(
    fileIds: string[],
    abort: AbortSignal,
  ): Promise<DownloadFile[] | null> {
    try {
      const result = await request(fileIds);
      if (abort.aborted) return null;
      dispatch({ type: "refreshed", ...result });
      return result.files;
    } catch (error) {
      if (!abort.aborted) {
        dispatch({
          type: "pause",
          error: errorMessage(error, LIST_FAILED),
        });
      }
      return null;
    }
  }

  async function prepare(files: DownloadFile[]) {
    const abort = signal();
    dispatch({ type: "work" });
    dispatch({
      type: "mark",
      ids: files.map((file) => file.id),
      state: "loading",
    });
    const gone: string[] = [];
    await mapLimit(files, SHARE_CONCURRENCY, async (file) => {
      try {
        const blob = await linksRef.current!.download(file.id, {
          signal: abort,
        });
        if (!blob) {
          gone.push(file.id);
          return;
        }
        prepared.current.set(
          file.id,
          new File([blob], file.filename, {
            type: file.mime,
            lastModified: file.addedAt,
          }),
        );
        dispatch({ type: "mark", ids: [file.id], state: "ready" });
      } catch {
        if (!abort.aborted) {
          dispatch({ type: "mark", ids: [file.id], state: "failed" });
        }
      }
    });
    if (abort.aborted) return;
    dropGone(gone);
    dispatch({ type: "pause" });
  }

  async function retryPrepare() {
    const abort = signal();
    const { failedIds } = summarizeJob(job).pack;
    dispatch({ type: "work" });
    const files = await refresh(failedIds, abort);
    if (files?.length) await prepare(files);
    // Ponawiane pliki zniknęły z galerii — wracamy do reszty paczki.
    else if (files) dispatch({ type: "pause" });
  }

  /** Przejście do następnej paczki udostępniania i jej automatyczne przygotowanie. */
  function nextSharePack() {
    dispatch({ type: "advance" });
    const next = job.packs[job.packIndex + 1];
    if (!next) return;
    const unsaved = next.filter((id) => job.states[id] !== "saved");
    void prepare(packFiles(job.files, unsaved));
  }

  function share() {
    const abort = signal();
    const { pack } = summarizeJob(job);
    const files = pack.readyIds.flatMap((id) => prepared.current.get(id) ?? []);
    const sharePromise = sharer(files);
    if (!sharePromise) return;
    setSharing(true);
    void sharePromise.then((result) => {
      if (abort.aborted) return;
      setSharing(false);
      if (result === "busy") return;
      if (result === "needs-gesture") {
        dispatch({ type: "pause", notice: NEEDS_GESTURE });
      } else if (result === "unsupported") {
        prepared.current.clear();
        modeRef.current = "anchor";
        setMode("anchor");
        dispatch({
          type: "requeue",
          ids: job.files
            .filter((file) => job.states[file.id] !== "saved")
            .map((file) => file.id),
          limits: packLimits("anchor", limitsRef.current!),
        });
        dispatch({ type: "pause", notice: SHARE_FALLBACK });
      } else if (result === "saved") {
        dispatch({ type: "mark", ids: pack.readyIds, state: "saved" });
        for (const id of pack.readyIds) prepared.current.delete(id);
        if (pack.failedIds.length === 0) nextSharePack();
        else dispatch({ type: "pause" });
      }
    });
  }

  async function runZip(
    fileIds: string[],
    {
      part,
      missing,
      needsFreshUrls,
    }: { part?: number; missing: boolean; needsFreshUrls: boolean },
  ) {
    const abort = signal();
    const name = zipArchiveName(eventSlug, Date.now(), { part, missing });
    // Okno zapisu musi otworzyć się od razu po kliknięciu.
    const target = await pickSaveTarget(name);
    if (target === "cancelled" || abort.aborted) return;
    dispatch({ type: "work" });
    const files = needsFreshUrls
      ? await refresh(fileIds, abort)
      : packFiles(job.files, fileIds);
    if (!files) return;
    if (!files.length) return dispatch({ type: "pause" });

    let unreported = 0;
    const onBytes = (bytes: number) => {
      unreported += bytes;
      if (unreported < PROGRESS_STEP_BYTES) return;
      dispatch({ type: "progress", bytes: unreported });
      unreported = 0;
    };
    const gone: string[] = [];
    try {
      const added = await writeZip({
        files,
        name,
        target,
        signal: abort,
        open: async (file) => {
          const response = await linksRef.current!.withLink(file.id, (link) =>
            fetchFile(link.url, {
              signal: abort,
              onBytes,
              read: async (opened) => opened,
            }),
          );
          if (!response) gone.push(file.id);
          return response;
        },
        onFailed: (id) =>
          dispatch({ type: "mark", ids: [id], state: "failed" }),
      });
      dispatch({ type: "mark", ids: added, state: "saved" });
      dispatch({ type: "advance" });
      dropGone(gone);
    } catch {
      if (abort.aborted) return;
      dropGone(gone);
      // Cała paczka zniknęła z galerii: to nie błąd ZIP.
      const empty = gone.length === files.length;
      dispatch({ type: "pause", error: empty ? undefined : ZIP_FAILED });
    }
  }

  function downloadZipPart() {
    const part = job.packs.length > 1 ? job.packIndex + 1 : undefined;
    void runZip(job.packs[job.packIndex], {
      part,
      missing: job.requeued,
      // Po błędzie i przy brakujących plikach linki mogły się zdezaktualizować.
      needsFreshUrls: job.requeued || job.error !== null,
    });
  }

  /** Po ZIP z brakami: nowa paczka tylko z plików, których nie udało się dodać. */
  function downloadMissingZip() {
    const { failedIds } = summarizeJob(job);
    const limits = packLimits("zip", limitsRef.current!);
    const packs = packIds(packFiles(job.files, failedIds), limits);
    dispatch({ type: "requeue", ids: failedIds, limits });
    void runZip(packs[0], {
      part: packs.length > 1 ? 1 : undefined,
      missing: true,
      needsFreshUrls: true,
    });
  }

  return {
    job,
    mode,
    retryList: () => setAttempt((value) => value + 1),
    prepare: () => void prepare(summarizeJob(job).pack.unsaved),
    sharing,
    retryPrepare: () => void retryPrepare(),
    skipFailed: nextSharePack,
    share,
    downloadFiles: () => void runAnchor(summarizeJob(job).pack.files, signal()),
    downloadZipPart,
    downloadMissingZip,
  };
}
