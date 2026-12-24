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
  EmptyTitle,
} from "@/components/ui/empty";
import { InlineLoadError, LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNotice } from "@/components/ui/status-notice";
import type { GalleryFilter, GalleryPage } from "@/lib/validation/gallery";
import { useUploads } from "@/features/upload/upload-context";
import { DownloadBar } from "@/features/download/components/download-bar";
import { ViewerDownloadButton } from "@/features/download/components/viewer-download-button";
import { cn } from "@/lib/utils/cn";
import { useSelection } from "../selection";
import { SelectionToolbar } from "./selection-toolbar";
import { useGallery } from "../use-gallery";
import { useViewerFallback } from "../use-viewer-fallback";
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
  eventSlug,
  allowDownload,
  footer,
}: {
  token: string;
  filter: GalleryFilter;
  initialPage: GalleryPage | null;
  uploadPath: string;
  /** Zmienia się, gdy gość skończy wysyłać plik — wtedy odświeżamy od razu. */
  refreshSignal: number;
  eventSlug: string;
  allowDownload: boolean;
  footer?: React.ReactNode;
}) {
  const gallery = useGallery(token, filter, initialPage);
  const { uploadOpen } = useUploads();
  const { refresh, loadMore } = gallery;
  const selection = useSelection();
  const selected = gallery.items.filter((item) => selection.ids.has(item.id));
  const openedFromGrid = useRef(false);
  const viewerId = useSearchParams().get(VIEWER_PARAM);
  const viewerIndex = viewerId
    ? gallery.items.findIndex((item) => item.id === viewerId)
    : -1;

  const fallback = useViewerFallback(gallery.items, viewerId, (id) => {
    if (id) setViewerParam(id, "replace");
    else closeViewer();
  });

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
  const activate = selection.active ? selection.toggle : openViewer;
  function closeViewer() {
    if (openedFromGrid.current) window.history.back();
    else setViewerParam(null, "replace");
    openedFromGrid.current = false;
  }

  let content: React.ReactNode;
  if (gallery.status === "loading") {
    content = (
      <div
        role="status"
        aria-busy="true"
        aria-label="Ładowanie galerii"
        className="grid grid-cols-3 gap-[3px] sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]"
      >
        {Array.from({ length: 12 }, (_, index) => (
          <Skeleton key={index} className="aspect-square rounded-[6px]" />
        ))}
      </div>
    );
  } else if (gallery.status === "error") {
    content = (
      <LoadError
        title="Nie udało się wczytać galerii"
        message={gallery.error}
        icon={<ImageOff aria-hidden />}
        onRetry={() => void gallery.retry()}
      />
    );
  } else if (gallery.items.length === 0) {
    content = (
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
  } else {
    content = (
      <>
        <VirtualGrid
          items={gallery.items}
          selectedIds={selection.active ? selection.ids : undefined}
          onActivate={activate}
          onNearEnd={loadMore}
        />
        {gallery.loadingMore && (
          <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Wczytywanie kolejnych…
          </p>
        )}
        {gallery.error && !gallery.loadingMore && (
          <InlineLoadError
            message={gallery.error}
            onRetry={() => void gallery.retry()}
          />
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
            onRetry={refresh}
            notice={fallback.notice}
            renderActions={
              allowDownload
                ? (item) => (
                    <ViewerDownloadButton
                      token={token}
                      eventSlug={eventSlug}
                      mediaId={item.id}
                    />
                  )
                : undefined
            }
            onDelete={(mediaId) =>
              fallback.expectRemoval(mediaId, () => gallery.removeItem(mediaId))
            }
          />
        )}
      </>
    );
  }

  return (
    <>
      {allowDownload && (gallery.items.length > 0 || selection.active) && (
        <SelectionToolbar
          active={selection.active}
          allSelected={selected.length === gallery.items.length}
          loadedCount={gallery.items.length}
          hasMore={gallery.nextCursor !== null}
          onEnter={selection.enter}
          onExit={selection.exit}
          onSelectAll={() =>
            selection.selectAll(gallery.items.map((item) => item.id))
          }
          onClear={selection.clear}
        />
      )}
      {viewerIndex < 0 && <StatusNotice>{fallback.notice}</StatusNotice>}
      {content}
      {(selection.active || footer) && (
        <div
          className={cn(
            "sticky bottom-0 z-10 -mx-3 mt-auto border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-auto sm:w-full sm:max-w-sm sm:border-0",
            // Pasek pobierania zostaje pod ręką także na komputerze.
            !selection.active && "sm:static",
          )}
        >
          {selection.active ? (
            <DownloadBar
              token={token}
              eventSlug={eventSlug}
              selected={selected}
              onDone={selection.exit}
            />
          ) : (
            footer
          )}
        </div>
      )}
    </>
  );
}
