"use client";

import { ImageOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FormError } from "@/components/ui/field-error";
import { Skeleton } from "@/components/ui/skeleton";
import type { GalleryFilter, GalleryPage } from "@/lib/validation/gallery";
import { useUploads } from "@/features/upload/upload-context";
import { useGallery } from "../use-gallery";
import { VirtualGrid } from "./virtual-grid";
import { MediaViewer } from "./media-viewer";

const VIEWER_PARAM = "m";

const EMPTY_TEXT: Record<
  GalleryFilter,
  { title: string; description: string }
> = {
  all: {
    title: "Nikt jeszcze nie dodał zdjęć",
    description: "Bądź pierwszy — dodaj zdjęcia albo filmy z tego dnia.",
  },
  video: {
    title: "Nie ma jeszcze filmów",
    description: "Dodaj krótki film z tego dnia.",
  },
  mine: {
    title: "Nie masz jeszcze swoich plików",
    description: "Twoje zdjęcia i filmy pojawią się tutaj.",
  },
};

/** Otwiera/zamyka podgląd przez `?m=<id>` (historia przeglądarki: „wstecz” zamyka podgląd). */
function setViewerParam(mediaId: string | null, mode: "push" | "replace") {
  const params = new URLSearchParams(window.location.search);
  if (mediaId) params.set(VIEWER_PARAM, mediaId);
  else params.delete(VIEWER_PARAM);
  const url = params.size ? `?${params}` : window.location.pathname;
  window.history[mode === "push" ? "pushState" : "replaceState"](null, "", url);
}

export function GalleryGrid({
  token,
  filter,
  initialPage,
  uploadPath,
  refreshSignal,
}: {
  token: string;
  filter: GalleryFilter;
  initialPage: GalleryPage | null;
  uploadPath: string;
  /** Zmienia się, gdy gość skończy wysyłać plik — wtedy odświeżamy od razu. */
  refreshSignal: number;
}) {
  const gallery = useGallery(token, filter, initialPage);
  const { uploadOpen } = useUploads();
  const { refresh, loadMore } = gallery;
  const openedFromGrid = useRef(false);
  const viewerId = useSearchParams().get(VIEWER_PARAM);
  const viewerIndex = viewerId
    ? gallery.items.findIndex((item) => item.id === viewerId)
    : -1;

  useEffect(() => {
    if (refreshSignal > 0) void refresh();
  }, [refreshSignal, refresh]);

  // Podgląd prawie na końcu wczytanej listy → doczytujemy dalej.
  useEffect(() => {
    if (viewerIndex >= 0 && viewerIndex >= gallery.items.length - 3)
      void loadMore();
  }, [viewerIndex, gallery.items.length, loadMore]);

  const openViewer = useCallback((mediaId: string) => {
    openedFromGrid.current = true;
    setViewerParam(mediaId, "push");
  }, []);
  const closeViewer = () => {
    if (openedFromGrid.current) window.history.back();
    else setViewerParam(null, "replace");
    openedFromGrid.current = false;
  };

  if (gallery.status === "loading") {
    return (
      <div
        aria-busy="true"
        aria-label="Ładowanie galerii"
        className="grid grid-cols-3 gap-[3px] sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]"
      >
        {Array.from({ length: 12 }, (_, index) => (
          <Skeleton key={index} className="aspect-square rounded-[6px]" />
        ))}
      </div>
    );
  }

  if (gallery.status === "error") {
    return (
      <Empty className="flex-none border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ImageOff aria-hidden />
          </EmptyMedia>
          <EmptyTitle>Nie udało się wczytać galerii</EmptyTitle>
          <EmptyDescription>{gallery.error}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void gallery.retry()}>Spróbuj ponownie</Button>
        </EmptyContent>
      </Empty>
    );
  }

  if (gallery.items.length === 0) {
    return (
      <Empty className="flex-none border border-dashed">
        <EmptyHeader>
          <EmptyTitle>{EMPTY_TEXT[filter].title}</EmptyTitle>
          {uploadOpen && (
            <EmptyDescription>
              {EMPTY_TEXT[filter].description}
            </EmptyDescription>
          )}
        </EmptyHeader>
        {uploadOpen && (
          <EmptyContent>
            <Button asChild>
              <Link href={uploadPath}>Dodaj zdjęcia i filmy</Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  }

  return (
    <>
      <VirtualGrid
        items={gallery.items}
        onOpen={openViewer}
        onNearEnd={loadMore}
      />
      {gallery.loadingMore && (
        <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
          Wczytywanie kolejnych…
        </p>
      )}
      {gallery.error && !gallery.loadingMore && (
        <div className="flex flex-col items-center gap-2 py-4">
          <FormError>{gallery.error}</FormError>
          <Button variant="outline" onClick={() => void gallery.retry()}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {viewerIndex >= 0 && (
        <MediaViewer
          items={gallery.items}
          index={viewerIndex}
          hasMore={gallery.nextCursor !== null}
          onNavigate={(index) =>
            setViewerParam(gallery.items[index].id, "replace")
          }
          onClose={closeViewer}
          onDelete={async (mediaId) => {
            const next =
              gallery.items[viewerIndex + 1] ?? gallery.items[viewerIndex - 1];
            await gallery.removeItem(mediaId);
            if (next) setViewerParam(next.id, "replace");
            else closeViewer();
          }}
        />
      )}
    </>
  );
}
