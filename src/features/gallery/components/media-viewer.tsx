"use client";

import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  LoaderCircle,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/components/ui/field-error";
import { errorMessage } from "@/lib/api/client";
import { formatTime } from "@/lib/format/date";
import type { GalleryItem } from "@/lib/validation/gallery";

const SWIPE_MIN_PX = 50;

type MediaViewerProps = {
  items: GalleryItem[];
  index: number;
  /** Są jeszcze niewczytane pliki (licznik pokazuje wtedy „z 60+”). */
  hasMore: boolean;
  onNavigate(index: number): void;
  onClose(): void;
  /** Brak = bez przycisku „Usuń” (np. załącznik wpisu usuwa się razem z wpisem). */
  onDelete?(mediaId: string): Promise<void>;
  /** Przycisk pobierania (tylko galeria z włączonym pobieraniem). */
  renderDownload?(item: GalleryItem): React.ReactNode;
};

const navButton =
  "absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/40 text-white hover:bg-black/60 hover:text-white disabled:opacity-0";

/** Pełnoekranowy podgląd: przesuwanie palcem, strzałki, klawiatura, usuwanie własnych plików. */
export function MediaViewer({
  items,
  index,
  hasMore,
  onNavigate,
  onClose,
  onDelete,
  renderDownload,
}: MediaViewerProps) {
  const item = items[index];
  const swipeStart = useRef<number | null>(null);
  const [deleteError, setDeleteError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** Plik, o którego usunięcie zapytano — nie zmienia się, nawet gdy podgląd pójdzie dalej. */
  const [confirmTarget, setConfirmTarget] = useState<string | null>(null);
  if (!item) return null;

  const hasPrevious = index > 0;
  const hasNext = index < items.length - 1;
  const go = (step: number) => {
    const target = index + step;
    if (target >= 0 && target < items.length) onNavigate(target);
  };

  async function confirmDelete() {
    if (!confirmTarget || !onDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(confirmTarget);
    } catch (error) {
      setDeleteError({
        id: confirmTarget,
        message: errorMessage(error, "Nie udało się usunąć pliku."),
      });
    } finally {
      setConfirmTarget(null);
      setDeleting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onKeyDown={(event) => {
          // Strzałki nie przełączają plików przy otwartym potwierdzeniu ani w odtwarzaczu filmu.
          if (confirmTarget || event.target instanceof HTMLVideoElement) return;
          // Zdarzenia z okien otwartych nad podglądem (portal) nas nie dotyczą.
          if (!event.currentTarget.contains(event.target as Node)) return;
          if (event.key === "ArrowLeft") go(-1);
          if (event.key === "ArrowRight") go(1);
        }}
        className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-neutral-950 p-0 text-white sm:max-w-none"
      >
        <DialogTitle className="sr-only">
          {item.kind === "video" ? "Podgląd filmu" : "Podgląd zdjęcia"}
        </DialogTitle>

        <div className="flex h-15 shrink-0 items-center justify-between px-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zamknij podgląd"
            onClick={onClose}
            className="text-white hover:bg-white/10 hover:text-white"
          >
            <X aria-hidden className="size-6" />
          </Button>
          <span className="text-sm text-white/70" aria-live="polite">
            {index + 1} / {items.length}
            {hasMore && "+"}
          </span>
          <span className="size-11" />
        </div>

        <div
          className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center"
          onPointerDown={(event) => {
            swipeStart.current = event.clientX;
          }}
          onPointerUp={(event) => {
            if (swipeStart.current === null) return;
            const delta = event.clientX - swipeStart.current;
            swipeStart.current = null;
            if (Math.abs(delta) >= SWIPE_MIN_PX) go(delta < 0 ? 1 : -1);
          }}
        >
          <ViewerMedia key={item.id} item={item} />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Poprzednie"
            disabled={!hasPrevious}
            onClick={() => go(-1)}
            className={`${navButton} left-2`}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Następne"
            disabled={!hasNext}
            onClick={() => go(1)}
            className={`${navButton} right-2`}
          >
            <ChevronRight aria-hidden className="size-6" />
          </Button>
        </div>

        <div className="flex shrink-0 flex-col gap-3 px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              {item.authorName && (
                <p className="text-[15px] font-semibold">
                  Dodano przez: {item.authorName}
                </p>
              )}
              <p className="text-sm text-white/70">
                {formatTime(item.publishedAt)}
                {item.status === "pending" &&
                  " · czeka na akceptację organizatora"}
              </p>
            </div>
            <div className="flex gap-2">
              {renderDownload?.(item)}
              {item.mine && onDelete && (
                <AlertDialog
                  open={confirmTarget !== null}
                  onOpenChange={(open) =>
                    setConfirmTarget(open ? item.id : null)
                  }
                >
                  <AlertDialogTrigger asChild>
                    <Button variant="inverse">
                      <Trash2 aria-hidden />
                      Usuń
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Usunąć ten plik?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Zniknie z galerii dla wszystkich gości. Tego nie da się
                        cofnąć.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Anuluj</AlertDialogCancel>
                      <Button
                        variant="destructive"
                        disabled={deleting}
                        onClick={confirmDelete}
                      >
                        {deleting ? "Usuwanie…" : "Usuń plik"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          </div>
          <FormError>
            {deleteError?.id === item.id && deleteError.message}
          </FormError>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Oryginał pliku ze stanami: ładowanie (miniatura + spinner — na słabym
 * internecie oryginał wczytuje się długo) i błąd z „Spróbuj ponownie”.
 */
function ViewerMedia({ item }: { item: GalleryItem }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const onReady = () => setState("ready");
  const onError = () => setState("error");

  if (state === "error") {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 px-6 text-center"
      >
        <ImageOff aria-hidden className="size-8 text-white/60" />
        <p>Nie udało się wczytać pliku. Sprawdź internet i spróbuj ponownie.</p>
        <Button
          variant="inverse"
          onClick={() => {
            setState("loading");
            setAttempt((value) => value + 1);
          }}
        >
          Spróbuj ponownie
        </Button>
      </div>
    );
  }

  return (
    <>
      {state === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center">
          {item.thumbUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- miniatura jako tło na czas ładowania
            <img
              src={item.thumbUrl}
              alt=""
              className="absolute max-h-full max-w-full object-contain opacity-60 blur-sm"
            />
          )}
          <LoaderCircle
            aria-label="Wczytywanie"
            className="relative size-8 animate-spin"
          />
        </div>
      )}
      {item.kind === "video" ? (
        <video
          key={attempt}
          src={item.url}
          poster={item.thumbUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={onReady}
          onError={onError}
          className="relative max-h-full max-w-full"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- oryginał z presigned URL storage
        <img
          key={attempt}
          src={item.url}
          alt={item.authorName ? `Zdjęcie od ${item.authorName}` : "Zdjęcie"}
          draggable={false}
          onLoad={onReady}
          onError={onError}
          className="relative max-h-full max-w-full object-contain select-none"
        />
      )}
    </>
  );
}
