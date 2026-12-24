"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { LIST_FAILED, requestExportFiles } from "./api-client";
import { hasUnconfirmedPack, missingFiles, wishesCoverage } from "./coverage";
import type { OutsideExport } from "@/lib/validation/export";
import { isExportKey, readSavedPacks, readWishesStamps } from "./saved-packs";

type ExportCheck = {
  /** Pliki, których nie ma w żadnej pobranej paczce. */
  missing: number;
  /** Spis wpisów nie był pobrany albo jest nieaktualny. */
  wishesMissing: boolean;
  /** Coś przekazano do pobrania bez potwierdzenia zapisu. */
  unconfirmed: boolean;
  /** Tego nie ma w żadnym eksporcie. */
  outside: OutsideExport;
  /** Ile plików i wpisów obejmuje eksport. */
  total: { files: number; wishes: number };
};

export type ExportCheckState =
  | { status: "checking" }
  | { status: "error"; message: string }
  | ({ status: "ready" } & ExportCheck);

/** Czy w tej przeglądarce pobrano już wszystko (z ukrytymi i oczekującymi). */
async function checkExport(eventId: string): Promise<ExportCheckState> {
  try {
    const { files, wishesStamp, wishesCount, outside } =
      await requestExportFiles(eventId, true);
    const saved = readSavedPacks(eventId);
    const spis = wishesCoverage(
      { current: wishesStamp, downloaded: readWishesStamps(eventId) },
      true,
    );
    return {
      status: "ready",
      outside,
      total: { files: files.length, wishes: wishesCount },
      missing: missingFiles(files, saved),
      wishesMissing: wishesCount > 0 && spis !== "current",
      // Sam spis (bez plików) przeglądarka też tylko przekazuje do pobrania.
      unconfirmed:
        hasUnconfirmedPack(saved) || (files.length === 0 && wishesCount > 0),
    };
  } catch (error) {
    return { status: "error", message: errorMessage(error, LIST_FAILED) };
  }
}

export function hasOutsideExport({ files, drafts }: OutsideExport): boolean {
  return files > 0 || drafts > 0;
}

/** Komplet, którego przeglądarka jest pewna. */
export function isExportConfirmed(state: ExportCheckState): boolean {
  return (
    state.status === "ready" &&
    state.missing === 0 &&
    !state.wishesMissing &&
    !state.unconfirmed &&
    !hasOutsideExport(state.outside)
  );
}

export function useExportCheck(eventId: string, enabled: boolean) {
  const [state, setState] = useState<ExportCheckState>({ status: "checking" });

  const check = useCallback(async () => {
    setState({ status: "checking" });
    const next = await checkExport(eventId);
    setState(next);
    return next;
  }, [eventId]);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const load = () =>
      void checkExport(eventId).then((next) => {
        if (!stale) setState(next);
      });
    load();
    // Paczki pobrane w drugiej karcie.
    const sync = ({ key }: StorageEvent) => {
      if (isExportKey(eventId, key)) load();
    };
    window.addEventListener("storage", sync);
    return () => {
      stale = true;
      window.removeEventListener("storage", sync);
    };
  }, [eventId, enabled]);

  return { state, check };
}
