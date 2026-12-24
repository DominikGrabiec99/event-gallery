import Link from "next/link";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { EventStatusBadge } from "@/features/events/components/event-status-badge";
import { formatEventMeta } from "@/features/events/labels";
import type { EventRecord } from "@/lib/db/schema";
import { loadEventCounts } from "../counts";

const SECTIONS = [
  { id: "overview", label: "Przegląd", path: "" },
  { id: "moderation", label: "Moderacja", path: "/moderation" },
  { id: "share", label: "Udostępnij", path: "/share" },
  { id: "settings", label: "Ustawienia", path: "/settings" },
  { id: "export", label: "Eksport", path: "/export" },
] as const;

/** Wspólna góra stron wydarzenia: nazwa, status i nawigacja. */
export async function EventHeader({
  event,
  current,
}: {
  event: EventRecord;
  current: (typeof SECTIONS)[number]["id"];
}) {
  const { pending } = await loadEventCounts(event.id);

  return (
    <header className="flex flex-col gap-3">
      <BackLink href="/admin">Wszystkie wydarzenia</BackLink>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl leading-tight break-words">
            {event.name}
          </h1>
          <EventStatusBadge status={event.status} />
        </div>
        <p className="text-muted-foreground">{formatEventMeta(event)}</p>
      </div>
      {/* Na telefonie po dwa w wierszu, a przy dużym tekście po jednym. */}
      <nav
        aria-label="Wydarzenie"
        className="flex flex-wrap gap-2 max-sm:*:flex-1 max-sm:*:basis-32"
      >
        {SECTIONS.map((section) => (
          <Button
            key={section.id}
            asChild
            variant={section.id === current ? "default" : "outline"}
          >
            <Link
              href={`/admin/events/${event.id}${section.path}`}
              aria-current={section.id === current ? "page" : undefined}
            >
              {section.label}
              {section.id === "moderation" && pending > 0 && (
                <span>
                  ({pending}
                  <span className="sr-only"> do akceptacji</span>)
                </span>
              )}
            </Link>
          </Button>
        ))}
      </nav>
    </header>
  );
}
