/** Przygotowanie obrazów do druku księgi i licznik gotowości. */
import type { GalleryItem } from "@/lib/validation/gallery";

export type PreparedPhoto =
  /** `lowQuality`: zamiast zdjęcia tylko mała miniatura. */
  | { status: "ready"; blob: Blob; lowQuality: boolean }
  /** Nie ma czego wydrukować (brak miniatury): w książce zostaje ramka. */
  | { status: "unavailable" }
  /** Błąd do ponowienia. */
  | { status: "failed" };

export type PhotoState =
  | { status: "loading" }
  /** `loaded`: obraz jest w dokumencie; `ready`: także zdekodowany. */
  | { status: "loaded" | "ready"; src: string; lowQuality: boolean }
  | { status: "unavailable" }
  | { status: "failed" };

export type PhotoTools = {
  /** `sizeBytes` = znany rozmiar do sprawdzenia; miniatury go nie mają. */
  download(url: string, sizeBytes: number | null): Promise<Blob>;
  /** Pomniejszony JPEG; null, gdy przeglądarka nie umie zdekodować. */
  shrink(blob: Blob): Promise<Blob | null>;
};

/**
 * Zdjęcie: oryginał, a gdy nie da się go zdekodować (np. HEIC), miniatura.
 * Film: tylko miniatura. Nieudane pobranie to błąd, a nie cicha zamiana na
 * gorszą wersję.
 */
export async function preparePhoto(
  file: Pick<GalleryItem, "kind" | "url" | "thumbUrl" | "sizeBytes">,
  { download, shrink }: PhotoTools,
): Promise<PreparedPhoto> {
  try {
    if (file.kind === "photo") {
      const blob = await shrink(await download(file.url, file.sizeBytes));
      if (blob) return { status: "ready", blob, lowQuality: false };
    }
    if (!file.thumbUrl) return { status: "unavailable" };
    const blob = await shrink(await download(file.thumbUrl, null));
    if (!blob) return { status: "failed" };
    // Dla filmu miniatura jest tym, co miało się wydrukować.
    return { status: "ready", blob, lowQuality: file.kind === "photo" };
  } catch {
    return { status: "failed" };
  }
}

type BookFile = Pick<GalleryItem, "id" | "kind">;
type States = Readonly<Record<string, PhotoState>>;

function summarize(files: readonly BookFile[], states: States) {
  const ids = (matches: (state: PhotoState) => boolean) =>
    files
      .map((file) => file.id)
      .filter((id) => matches(states[id] ?? { status: "loading" }));
  return {
    total: files.length,
    /** Zdekodowane w pełnej jakości. */
    done: ids((state) => state.status === "ready" && !state.lowQuality).length,
    pending: ids((s) => s.status === "loading" || s.status === "loaded").length,
    failed: ids((state) => state.status === "failed"),
    unavailable: ids((state) => state.status === "unavailable"),
    lowQuality: ids((state) => "lowQuality" in state && state.lowQuality),
  };
}

/**
 * Osobno zdjęcia i klatki filmów. Komplet (`clean`) to brak czekających,
 * nieudanych, pustych ramek i miniatur zamiast zdjęć.
 */
export function bookProgress(files: readonly BookFile[], states: States) {
  const all = summarize(files, states);
  return {
    photos: summarize(
      files.filter((file) => file.kind === "photo"),
      states,
    ),
    videos: summarize(
      files.filter((file) => file.kind === "video"),
      states,
    ),
    pending: all.pending,
    failed: all.failed,
    clean: all.done === all.total,
  };
}
