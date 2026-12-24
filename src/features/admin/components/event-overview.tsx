import { Film, Image as ImageIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { VideoBadge } from "@/features/gallery/components/video-badge";
import { toGalleryItem } from "@/features/gallery/server";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { expiredRetention } from "@/features/events/retention";
import { formatBytes } from "@/lib/format/bytes";
import { MODERATION_STATUSES } from "@/lib/validation/moderation";
import { getStorage } from "@/lib/storage";
import { countLeftovers } from "../cleanup";
import { estimateR2MonthlyCost, R2_PRICING } from "../cost";
import { loadEventCounts, totalCount, type StatusCounts } from "../counts";
import { MODERATION_STATUS_LABELS, moderationPath } from "../labels";
import { getEventUsage, listRecentMedia } from "../stats";
import { CleanupCard } from "./cleanup-card";
import { RetentionReminder } from "./retention-reminder";

const usd = new Intl.NumberFormat("pl-PL", {
  style: "currency",
  currency: "USD",
});

function breakdown(counts: StatusCounts): React.ReactNode {
  return MODERATION_STATUSES.map((status) => (
    <span key={status} className="block">
      {MODERATION_STATUS_LABELS[status]}: {counts[status]}
    </span>
  ));
}

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    // `dt` i `dd` bezpośrednio w karcie: w `dl` wolno owinąć je tylko raz.
    <Card className="gap-1 px-3 py-4 sm:px-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold break-words sm:text-2xl">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </Card>
  );
}

export async function EventOverview({ event }: { event: EventRecord }) {
  const db = getDb();
  const storage = getStorage();
  const counts = await loadEventCounts(event.id);
  const { guests, bytes } = await getEventUsage(db, event.id);
  const recent = await Promise.all(
    (await listRecentMedia(db, event.id)).map((record) =>
      toGalleryItem(record, event, storage, undefined),
    ),
  );
  const { photo, video } = counts.media;
  const expired = expiredRetention(event);
  const leftovers = await countLeftovers(db, event.id);

  return (
    <div className="flex flex-col gap-6">
      {expired && <RetentionReminder eventId={event.id} end={expired} />}
      {counts.pending > 0 && (
        <Button
          asChild
          size="lg"
          // Po terminie główną akcją jest eksport.
          variant={expired ? "outline" : "default"}
          className="self-stretch sm:self-start"
        >
          <Link
            href={moderationPath(event.id, {
              type: counts.files.pending > 0 ? "media" : "wishes",
              status: "pending",
            })}
          >
            Do akceptacji: {counts.pending}
          </Link>
        </Button>
      )}

      <CleanupCard eventId={event.id} {...leftovers} />

      <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-3 lg:grid-cols-3">
        <Stat
          label="Zdjęcia"
          value={totalCount(photo)}
          note={breakdown(photo)}
        />
        <Stat label="Filmy" value={totalCount(video)} note={breakdown(video)} />
        <Stat label="Goście" value={guests} />
        <Stat label="Wpisy w księdze" value={totalCount(counts.wishes)} />
        <Stat
          label="Zajęte miejsce"
          value={`ok. ${formatBytes(bytes)}`}
          note="Z załącznikami księgi i miniaturami."
        />
        <Stat
          label="Szacowany koszt na miesiąc"
          value={usd.format(estimateR2MonthlyCost(bytes))}
          note={`Szacunek: samo przechowywanie. Darmowe ${R2_PRICING.freeGb} GB jest wspólne dla całego konta.`}
        />
      </dl>

      <section aria-labelledby="recent" className="flex flex-col gap-3">
        <h2 id="recent" className="text-lg font-semibold">
          Ostatnio dodane
        </h2>
        {recent.length === 0 ? (
          <Empty className="flex-none border bg-background">
            <EmptyHeader>
              <EmptyTitle>Goście nie dodali jeszcze plików</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {recent.map((item) => {
              const Icon = item.kind === "video" ? Film : ImageIcon;
              const status = item.status as keyof StatusCounts;
              return (
                <li key={item.id}>
                  <Link
                    href={moderationPath(event.id, { type: "media", status })}
                    aria-label={`${item.kind === "video" ? "Film" : "Zdjęcie"}, ${MODERATION_STATUS_LABELS[status]} — przejdź do moderacji`}
                    className="relative flex aspect-square items-center justify-center overflow-hidden rounded-md bg-secondary text-muted-foreground"
                  >
                    {item.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- miniatura z presigned URL storage
                      <img
                        src={item.thumbUrl}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <Icon aria-hidden className="size-6" />
                    )}
                    {item.kind === "video" && (
                      <VideoBadge durationS={item.durationS} />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
