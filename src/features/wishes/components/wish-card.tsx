"use client";

import { Clock, Film, Play } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerMedia } from "@/features/gallery/components/media-viewer";
import { formatDuration, formatTime } from "@/lib/format/date";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { cn } from "@/lib/utils/cn";
import type { GalleryItem } from "@/lib/validation/gallery";
import type { WishItem } from "@/lib/validation/wishes";

/** Miniatura załącznika; kliknięcie otwiera pełny podgląd. */
function AttachmentThumb({
  attachment,
  onOpen,
}: {
  attachment: GalleryItem;
  onOpen: () => void;
}) {
  const label =
    attachment.kind === "video" ? "Odtwórz film z życzeniami" : "Pokaż zdjęcie";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-secondary"
    >
      {attachment.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatura z presigned URL storage
        <img
          src={attachment.thumbUrl}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <Film aria-hidden className="m-auto size-6 text-muted-foreground" />
      )}
      {attachment.kind === "video" && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-13 items-center justify-center rounded-full bg-black/50 text-white">
            <Play aria-hidden className="size-5 fill-current" />
          </span>
          {attachment.durationS !== null && (
            <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
              {formatDuration(attachment.durationS)}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

/** Załącznik od razu do obejrzenia (strona pojedynczego wpisu). */
function AttachmentStage({
  attachment,
  onRetry,
}: {
  attachment: GalleryItem;
  onRetry?: () => Promise<void>;
}) {
  const { width, height, thumbUrl } = attachment;
  // Odtwarzacz dopiero po hydratacji: zdarzeń wczytania i błędu sprzed niej
  // React nie zobaczy i zostałoby wieczne „Wczytywanie”.
  const hydrated = useClientValue(() => true, false);
  return (
    <div
      data-surface="dark"
      className="relative flex max-h-[70dvh] min-h-60 w-full items-center justify-center overflow-hidden rounded-md bg-neutral-950 text-white"
      style={{ aspectRatio: width && height ? width / height : 4 / 3 }}
    >
      {hydrated ? (
        <ViewerMedia
          item={attachment}
          className="size-full object-contain"
          openFileLink
          onRetry={onRetry}
        />
      ) : thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatura z presigned URL storage
        <img src={thumbUrl} alt="" className="size-full object-contain" />
      ) : (
        <Skeleton className="absolute inset-0 rounded-none bg-white/10" />
      )}
    </div>
  );
}

export function WishCard({
  wish,
  onOpenAttachment,
  onRetryAttachment,
  children,
  className,
  timeLabel,
}: {
  wish: WishItem;
  /** Zamiast samej godziny, np. pełna data na stronie wpisu. */
  timeLabel?: string;
  /** Brak = zdjęcie albo odtwarzacz od razu w karcie, zamiast miniatury. */
  onOpenAttachment?: (attachment: GalleryItem) => void;
  /** Świeży link przed ponownym wczytaniem załącznika w karcie. */
  onRetryAttachment?: () => Promise<void>;
  /** Akcje pod wpisem: edycja autora albo moderacja. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <article
      className={cn("flex flex-col gap-3 rounded-lg bg-muted p-4", className)}
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold break-words">
          {wish.guestName}
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground">
          {timeLabel ?? formatTime(wish.addedAt)}
          {wish.edited && " · edytowano"}
        </span>
      </header>
      <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-line text-foreground/90">
        {wish.body}
      </p>
      {wish.attachment &&
        (onOpenAttachment ? (
          <AttachmentThumb
            attachment={wish.attachment}
            onOpen={() => onOpenAttachment(wish.attachment!)}
          />
        ) : (
          <AttachmentStage
            attachment={wish.attachment}
            onRetry={onRetryAttachment}
          />
        ))}
      {wish.status === "pending" && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock aria-hidden className="size-3.5" />
          Czeka na akceptację organizatora
        </p>
      )}
      {children}
    </article>
  );
}
