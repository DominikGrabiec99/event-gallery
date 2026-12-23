"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchFile, readWholeFile } from "@/features/download/fetch-file";
import { apiFetch, errorMessage } from "@/lib/api/client";
import { mapLimit } from "@/lib/async/collections";
import { drawScaled, loadImage } from "@/lib/browser/image";
import type { GalleryItem } from "@/lib/validation/gallery";
import {
  bookProgress,
  preparePhoto,
  type PhotoState,
  type PhotoTools,
} from "./book-photos";

const PARALLEL = 2;
/**
 * Największy rozmiar w druku (124 × 65 mm) przy 300 dpi: więcej nie poprawi
 * wydruku, a przy setkach zdjęć zdekodowane obrazy zajęłyby gigabajty.
 */
const PRINT_IMAGE = {
  maxWidth: 1465,
  maxHeight: 768,
  mime: "image/jpeg",
  quality: 0.85,
  background: "white",
};
const RETRY_FAILED = "Nie udało się pobrać zdjęć. Sprawdź połączenie.";

function browserTools(signal: AbortSignal): PhotoTools {
  return {
    download: (url, sizeBytes) =>
      fetchFile(url, {
        signal,
        read: (response) =>
          sizeBytes === null
            ? response.blob()
            : readWholeFile(response, sizeBytes),
      }),
    async shrink(blob) {
      const url = URL.createObjectURL(blob);
      try {
        const image = await loadImage(url);
        return (
          image &&
          (await drawScaled(
            image,
            image.naturalWidth,
            image.naturalHeight,
            PRINT_IMAGE,
          ))
        );
      } finally {
        // Oryginał zwalniamy od razu; zostaje tylko pomniejszona kopia.
        URL.revokeObjectURL(url);
      }
    },
  };
}

/** Obrazy księgi: po dwa naraz, z ponowieniem na świeżych linkach. */
export function useBookPhotos(
  eventId: string,
  files: GalleryItem[],
  stamp: string,
) {
  const [states, setStates] = useState<Record<string, PhotoState>>({});
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  /** Wpisy zmieniły się od wczytania strony: ta książka jest nieaktualna. */
  const [stale, setStale] = useState(false);
  const abort = useRef<AbortSignal>(null);
  const urls = useRef(new Set<string>());

  const setState = useCallback((id: string, state: PhotoState) => {
    setStates((current) => ({ ...current, [id]: state }));
  }, []);

  /** `previous`: co przywrócić, gdy ponowne pobranie się nie uda. */
  const load = useCallback(
    (
      list: GalleryItem[],
      signal: AbortSignal,
      previous: Record<string, PhotoState> = {},
    ) =>
      mapLimit(list, PARALLEL, async (file) => {
        if (signal.aborted) return;
        const result = await preparePhoto(file, browserTools(signal));
        if (signal.aborted) return;
        if (result.status === "failed") {
          setState(file.id, previous[file.id] ?? result);
        } else if (result.status === "unavailable") {
          setState(file.id, result);
        } else {
          const src = URL.createObjectURL(result.blob);
          urls.current.add(src);
          const { lowQuality } = result;
          setState(file.id, { status: "loaded", src, lowQuality });
        }
      }),
    [setState],
  );

  useEffect(() => {
    const controller = new AbortController();
    const created = urls.current;
    abort.current = controller.signal;
    void load(files, controller.signal);
    return () => {
      controller.abort();
      created.forEach((url) => URL.revokeObjectURL(url));
      created.clear();
      setStates({});
    };
  }, [files, load]);

  async function retry(ids: string[]) {
    setRetrying(true);
    setRetryError(null);
    try {
      // Linki wygasają po godzinie, więc bierzemy świeże.
      const fresh = await apiFetch<{ photos: GalleryItem[]; stamp: string }>(
        `/api/admin/events/${eventId}/guestbook/photos`,
        { fallbackMessage: RETRY_FAILED },
      );
      if (fresh.stamp !== stamp) {
        setStale(true);
        return;
      }
      const list = fresh.photos.filter((file) => ids.includes(file.id));
      const previous = Object.fromEntries(
        list
          .filter((file) => states[file.id]?.status === "ready")
          .map((file) => [file.id, states[file.id]]),
      );
      list.forEach((file) => setState(file.id, { status: "loading" }));
      await load(list, abort.current!, previous);
    } catch (error) {
      setRetryError(errorMessage(error, RETRY_FAILED));
    } finally {
      setRetrying(false);
    }
  }

  return {
    states,
    progress: bookProgress(files, states),
    retry,
    retrying,
    retryError,
    stale,
    markDecoded: (id: string, src: string, lowQuality: boolean) =>
      setState(id, { status: "ready", src, lowQuality }),
    markBroken: (id: string) => setState(id, { status: "failed" }),
  };
}
