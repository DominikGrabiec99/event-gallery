"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { pickSaveTarget } from "@/features/download/zip";
import { zipArchiveName } from "@/features/download/filename";
import { createLinkSource } from "@/features/download/links";
import { errorMessage } from "@/lib/api/client";
import { useBeforeUnloadWarning } from "@/lib/hooks/use-before-unload-warning";
import { MB } from "@/lib/validation/limits";
import { formatFileCount } from "@/lib/format/plural";
import {
  fetchWishesText,
  LIST_FAILED,
  requestExportFiles,
  requestExportLinks,
} from "./api-client";
import { recordPack, type ExportPack } from "./packs";
import { DamagedPackError, downloadPack } from "./run-pack";
import {
  addWishesStamps,
  isExportKey,
  readSavedPacks,
  readWishesStamps,
  writeSavedPacks,
} from "./saved-packs";
import { exportReducer, INITIAL_EXPORT } from "./state";

/** Bez okna zapisu cała paczka siedzi w pamięci przeglądarki. */
export const MEMORY_PACK_BYTES = 500 * MB;
/** Co ile pobranych bajtów odświeżamy pasek postępu. */
const PROGRESS_STEP_BYTES = 256 * 1024;

const PACK_FAILED =
  "Nie udało się pobrać paczki. Sprawdź połączenie i spróbuj ponownie.";
const DAMAGED_PACK =
  "Żadnego pliku nie udało się dodać: pobrana treść ma zły rozmiar (plik może być uszkodzony).";
const DISK_FULL = "Brak miejsca na dysku. Zwolnij miejsce i spróbuj ponownie.";
const NO_PICKER =
  "Nie udało się otworzyć okna zapisu. Spróbuj ponownie za chwilę.";

/** Ponownie pobrana paczka ma mniej plików niż poprzednia: ile i dlaczego. */
function poorerNotice(
  number: number,
  gone: number,
  failed: number,
  unpublished: boolean,
): string | null {
  if (!gone && !failed) return null;
  const reasons = [
    gone &&
      `${formatFileCount(gone)}: ${unpublished ? "usunięte z wydarzenia" : "usunięte albo ukryte, a „Dołącz ukryte i oczekujące” jest wyłączone"}`,
    failed &&
      `${formatFileCount(failed)}: nie udało się pobrać (są w paczce brakujących)`,
  ].filter(Boolean);
  return `Nowe archiwum paczki ${number} ma mniej plików niż poprzednie. ${reasons.join("; ")}. Jeśli chcesz je mieć, zachowaj poprzedni plik.`;
}

export function useExport({
  eventId,
  eventSlug,
}: {
  eventId: string;
  eventSlug: string;
}) {
  const [includeUnpublished, setIncludeUnpublished] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, dispatch] = useReducer(exportReducer, INITIAL_EXPORT);
  /** Jedna paczka naraz; ustawiane synchronicznie przy kliknięciu. */
  const running = useRef<AbortController>(null);
  const scope = useRef(includeUnpublished);
  useBeforeUnloadWarning(state.active !== null);

  useEffect(() => {
    let stale = false;
    dispatch({ type: "load", reset: scope.current !== includeUnpublished });
    scope.current = includeUnpublished;
    requestExportFiles(eventId, includeUnpublished).then(
      ({ files, wishesStamp, outside }) => {
        if (stale) return;
        dispatch({
          type: "loaded",
          files,
          outside,
          saved: readSavedPacks(eventId),
          wishes: {
            current: wishesStamp,
            downloaded: readWishesStamps(eventId),
          },
          checkedAt: Date.now(),
        });
      },
      (error) => {
        if (stale) return;
        dispatch({
          type: "load-failed",
          message: errorMessage(error, LIST_FAILED),
        });
      },
    );
    return () => {
      stale = true;
    };
  }, [eventId, includeUnpublished, attempt]);

  // Paczki i spisy pobrane w drugiej karcie.
  useEffect(() => {
    const sync = ({ key }: StorageEvent) => {
      if (!isExportKey(eventId, key)) return;
      dispatch({
        type: "synced",
        saved: readSavedPacks(eventId),
        downloaded: readWishesStamps(eventId),
      });
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [eventId]);

  const reload = () => setAttempt((value) => value + 1);

  // Wyjście ze strony przerywa pobieranie.
  useEffect(() => () => running.current?.abort(), []);

  async function start(pack: ExportPack, skipFailed: boolean) {
    if (running.current || state.refreshing) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const { number, saved } = pack;
    // Ponowne pobranie nie zawęża zakresu z pierwszego razu.
    const unpublished = includeUnpublished || (saved?.unpublished ?? false);
    const name = zipArchiveName(`${eventSlug}_calosc`, Date.now(), {
      part: number,
      missing: pack.missing,
    });
    try {
      // Okno zapisu musi otworzyć się od razu po kliknięciu.
      const target = await pickSaveTarget(name);
      if (target === "cancelled" || signal.aborted) return;
      dispatch({ type: "start", pack });
      // Okno zawiodło, a paczka jest za duża, żeby trzymać ją w pamięci.
      if (
        !target &&
        window.showSaveFilePicker !== undefined &&
        pack.bytes > MEMORY_PACK_BYTES
      ) {
        dispatch({ type: "stopped", message: NO_PICKER });
        return;
      }
      let reported = 0;
      const result = await downloadPack({
        ids: pack.ids,
        links: createLinkSource({
          ids: pack.ids,
          request: (ids) =>
            requestExportLinks(eventId, ids, unpublished, signal),
        }),
        wishesText:
          number === 1
            ? () => fetchWishesText(eventId, unpublished, signal)
            : undefined,
        name,
        target,
        signal,
        skipFailed,
        onBytes: (bytes) => {
          if (Math.abs(bytes - reported) < PROGRESS_STEP_BYTES) return;
          reported = bytes;
          dispatch({ type: "progress", bytes });
        },
      });
      if (signal.aborted) return;
      const failedIds = result.failures.map((failure) => failure.id);
      // Brakujący plik, który znowu się nie udał, nie tworzy kolejnej paczki.
      const lost = pack.missing
        ? result.failures.flatMap((failure) =>
            failure.file && (failure.permanent || skipFailed)
              ? [failure.file]
              : [],
          )
        : [];
      const damaged = result.failures.filter((failure) => failure.damaged);
      const record = recordPack(
        readSavedPacks(eventId),
        {
          number,
          ids: result.addedIds,
          failedIds,
          lost,
          bytes: result.bytes,
          savedAt: Date.now(),
          unpublished,
          confirmed: target !== null,
          wishesFailed: result.wishesFailed,
        },
        { again: saved !== null },
      );
      writeSavedPacks(eventId, record.saved);
      const added = new Set(result.addedIds);
      const dropped = saved?.ids.filter((id) => !added.has(id)) ?? [];
      const failed = dropped.filter((id) => failedIds.includes(id)).length;
      const notices = [
        record.number === number
          ? poorerNotice(number, dropped.length - failed, failed, unpublished)
          : `Paczkę ${number} pobrano w międzyczasie w innej karcie, więc tę zapisaliśmy jako paczkę ${record.number}.`,
        damaged.length > 0 &&
          `${formatFileCount(damaged.length)} ze złym rozmiarem (mogą być uszkodzone).`,
      ].filter(Boolean);
      dispatch({
        type: "finished",
        saved: record.saved,
        downloaded: addWishesStamps(eventId, result.wishesStamps),
        skippedIds: result.missingIds,
        notice: notices.join(" ") || null,
      });
      // Świeża lista, zanim panel ogłosi komplet.
      reload();
    } catch (error) {
      if (signal.aborted) return;
      // Błąd zapisu nie przerywa sam trwającego pobierania pliku.
      controller.abort();
      dispatch({
        type: "stopped",
        message:
          (error as Error).name === "QuotaExceededError"
            ? DISK_FULL
            : error instanceof DamagedPackError
              ? DAMAGED_PACK
              : PACK_FAILED,
        // Pobranej paczki nie zastępujemy pustą; niepobrana może blokować resztę.
        canSkip: saved === null,
      });
    } finally {
      if (running.current === controller) running.current = null;
    }
  }

  return {
    state,
    includeUnpublished,
    setIncludeUnpublished,
    reload,
    /** Sam `wpisy.txt` pobrany przyciskiem. */
    wishesDownloaded: (stamps: string[]) => {
      dispatch({
        type: "synced",
        saved: readSavedPacks(eventId),
        downloaded: addWishesStamps(eventId, stamps),
      });
      // Spis nowszy niż lista: sprawdzamy ją jeszcze raz.
      if (!stamps.includes(state.wishes.current)) reload();
    },
    start: (pack: ExportPack, { skipFailed = false } = {}) =>
      void start(pack, skipFailed),
    /** Pliki „nie do pobrania” wracają do paczek brakujących. */
    retryLost: () => {
      const saved = readSavedPacks(eventId).map((pack) => ({
        ...pack,
        lost: [],
      }));
      writeSavedPacks(eventId, saved);
      dispatch({
        type: "synced",
        saved,
        downloaded: readWishesStamps(eventId),
      });
    },
    cancel: () => {
      running.current?.abort();
      running.current = null;
      dispatch({ type: "stopped" });
    },
  };
}
