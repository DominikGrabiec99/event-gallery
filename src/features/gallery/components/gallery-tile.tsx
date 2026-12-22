import { Clock, Film, Image as ImageIcon, Play } from "lucide-react";
import { memo } from "react";
import { formatDuration } from "@/lib/format/date";
import type { GalleryItem } from "@/lib/validation/gallery";

/** Memo: przy przewijaniu wirtualnej siatki kafelki nie renderują się ponownie. */
export const GalleryTile = memo(function GalleryTile({
  item,
  onOpen,
}: {
  item: GalleryItem;
  onOpen: (mediaId: string) => void;
}) {
  const label = `${item.kind === "video" ? "Film" : "Zdjęcie"}${
    item.authorName ? ` od ${item.authorName}` : ""
  }`;
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      aria-label={label}
      className="relative block size-full overflow-hidden rounded-[6px] bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none"
    >
      {item.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatury z presigned URL storage, bez optymalizacji Next
        <img
          src={item.thumbUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          {item.kind === "video" ? (
            <Film aria-hidden className="size-6" />
          ) : (
            <ImageIcon aria-hidden className="size-6" />
          )}
        </span>
      )}
      {item.kind === "video" && (
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
          <Play aria-hidden className="size-2.5 fill-current" />
          {item.durationS !== null ? formatDuration(item.durationS) : "Film"}
        </span>
      )}
      {item.status === "pending" && (
        <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground">
          <Clock aria-hidden className="size-3" />
          Czeka na akceptację
        </span>
      )}
    </button>
  );
});
