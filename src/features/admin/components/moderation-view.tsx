import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { getStorage } from "@/lib/storage";
import { cn } from "@/lib/utils/cn";
import {
  MODERATION_STATUSES,
  MODERATION_TYPES,
  moderationSearchSchema,
  type ModerationStatus,
  type ModerationType,
} from "@/lib/validation/moderation";
import type { FeedCursor } from "@/lib/validation/feed";
import { loadEventCounts } from "../counts";
import {
  MODERATION_STATUS_LABELS,
  MODERATION_TYPE_LABELS,
  moderationPath,
} from "../labels";
import { listModerationMedia, listModerationWishes } from "../moderation-list";
import { MediaModeration } from "./media-moderation";
import { WishModeration } from "./wish-moderation";

function FilterLink({
  active,
  href,
  children,
}: {
  active: boolean;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      asChild
      variant="outline"
      className={cn(
        // Liczba może zejść do drugiej linii: trzy filtry mieszczą się na 360 px.
        "flex-wrap content-center gap-x-1 gap-y-0 px-1 py-1 shadow-none",
        active
          ? "border-2 border-primary font-semibold text-primary"
          : "border-transparent bg-secondary text-muted-foreground",
      )}
    >
      <Link href={href} aria-current={active ? "true" : undefined}>
        {children}
      </Link>
    </Button>
  );
}

async function ModerationList({
  event,
  type,
  status,
  cursor,
}: {
  event: EventRecord;
  type: ModerationType;
  status: ModerationStatus;
  cursor?: FeedCursor;
}) {
  const query = { status, cursor };
  return type === "media" ? (
    <MediaModeration
      eventId={event.id}
      status={status}
      page={await listModerationMedia(getDb(), getStorage(), event, query)}
    />
  ) : (
    <WishModeration
      eventId={event.id}
      status={status}
      page={await listModerationWishes(getDb(), getStorage(), event, query)}
    />
  );
}

/** Filtry z liczbami i lista do moderacji; domyślnie to, co czeka. */
export async function ModerationView({
  event,
  searchParams,
}: {
  event: EventRecord;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const search = moderationSearchSchema.parse(searchParams);
  const counts = await loadEventCounts(event.id);
  const byType = { media: counts.files, wishes: counts.wishes };
  const type =
    search.type ??
    (counts.files.pending === 0 && counts.wishes.pending > 0
      ? "wishes"
      : "media");
  const { status } = search;
  if (!status) {
    // Filtr zapisujemy w adresie: inaczej po zatwierdzeniu ostatniej pozycji
    // odświeżona strona sama przeskoczyłaby na inną listę.
    redirect(
      moderationPath(event.id, {
        type,
        status: byType[type].pending > 0 ? "pending" : "visible",
      }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <nav
        aria-label="Co moderować"
        className="flex flex-wrap gap-1.5 max-sm:*:flex-1 max-sm:*:basis-32"
      >
        {MODERATION_TYPES.map((value) => (
          <FilterLink
            key={value}
            active={value === type}
            href={moderationPath(event.id, { type: value })}
          >
            {MODERATION_TYPE_LABELS[value]}
          </FilterLink>
        ))}
      </nav>
      <nav
        aria-label="Status"
        className="flex flex-wrap gap-1.5 border-t pt-3 max-sm:*:flex-1 max-sm:*:basis-20"
      >
        {MODERATION_STATUSES.map((value) => (
          <FilterLink
            key={value}
            active={value === status}
            href={moderationPath(event.id, { type, status: value })}
          >
            <span>{MODERATION_STATUS_LABELS[value]}</span>{" "}
            <span>({byType[type][value]})</span>
          </FilterLink>
        ))}
      </nav>
      <Suspense
        key={`${type}-${status}`}
        fallback={
          <div
            role="status"
            aria-busy="true"
            aria-label="Ładowanie"
            className="grid grid-cols-3 gap-[3px] sm:grid-cols-6"
          >
            {Array.from({ length: 12 }, (_, index) => (
              <Skeleton key={index} className="aspect-square rounded-[6px]" />
            ))}
          </div>
        }
      >
        <ModerationList
          event={event}
          type={type}
          status={status}
          cursor={search.cursor}
        />
      </Suspense>
    </div>
  );
}
