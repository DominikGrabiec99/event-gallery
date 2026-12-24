import { Play } from "lucide-react";
import { formatDuration } from "@/lib/format/date";

/** Znacznik filmu na miniaturze: ikona odtwarzania i długość. */
export function VideoBadge({ durationS }: { durationS: number | null }) {
  return (
    <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
      <Play aria-hidden className="size-2.5 fill-current" />
      {durationS !== null ? formatDuration(durationS) : "Film"}
    </span>
  );
}
