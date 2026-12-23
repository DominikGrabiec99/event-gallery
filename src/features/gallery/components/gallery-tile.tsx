import { Check, Clock, Film, Image as ImageIcon } from "lucide-react";
import { memo } from "react";
import { cn } from "@/lib/utils/cn";
import type { GalleryItem } from "@/lib/validation/gallery";
import { VideoBadge } from "./video-badge";

/** Memo: przy przewijaniu wirtualnej siatki kafelki nie renderują się ponownie. */
export const GalleryTile = memo(function GalleryTile({
  item,
  selected,
  onActivate,
  showStatus = true,
}: {
  item: GalleryItem;
  /** undefined = poza trybem zaznaczania. */
  selected?: boolean;
  onActivate: (mediaId: string) => void;
  /** W moderacji status wynika z filtra, więc go nie powtarzamy. */
  showStatus?: boolean;
}) {
  const waiting = showStatus && item.status === "pending";
  const label = `${item.kind === "video" ? "Film" : "Zdjęcie"}${
    item.authorName ? ` od ${item.authorName}` : ""
  }${waiting ? ", czeka na akceptację" : ""}`;
  return (
    <button
      type="button"
      onClick={() => onActivate(item.id)}
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        "relative block size-full overflow-hidden rounded-[6px] bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none",
        selected && "ring-4 ring-primary ring-inset",
      )}
    >
      {item.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatury z presigned URL storage, bez optymalizacji Next
        <img
          src={item.thumbUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn("size-full object-cover", selected && "scale-90")}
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
      {item.kind === "video" && <VideoBadge durationS={item.durationS} />}
      {selected !== undefined && (
        <span
          aria-hidden
          className={cn(
            "absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white",
            selected ? "bg-primary text-primary-foreground" : "bg-black/40",
          )}
        >
          {selected && <Check className="size-4" />}
        </span>
      )}
      {waiting && (
        // Krótko, obok znacznika zaznaczenia i nad czasem filmu; pełny opis w etykiecie.
        <span
          aria-hidden
          className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground"
        >
          <Clock className="size-3" />
          Czeka
        </span>
      )}
    </button>
  );
});
