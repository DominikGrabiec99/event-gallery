import type { Metadata } from "next";
import { CalendarPlus, ChartColumn, QrCode, Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { StatusNotice } from "@/components/ui/status-notice";
import { RetentionReminder } from "@/features/admin/components/retention-reminder";
import { deletePath } from "@/features/admin/labels";
import { expiredRetention } from "@/features/events/retention";
import { EventStatusBadge } from "@/features/events/components/event-status-badge";
import { requireAdmin } from "@/features/admin/auth";
import { formatEventMeta } from "@/features/events/labels";
import { EVENTS_PAGE_SIZE, listEvents } from "@/features/events/queries";
import { getDb } from "@/lib/db/client";
import { listPageSchema } from "@/lib/validation/events";

export const metadata: Metadata = { title: "Wydarzenia" };

const pagePath = (page: number) =>
  page === 1 ? "/admin" : `/admin?page=${page}`;

function NewEventButton() {
  return (
    <Button asChild>
      <Link href="/admin/events/new">
        <CalendarPlus aria-hidden />
        Nowe wydarzenie
      </Link>
    </Button>
  );
}

export default async function AdminEventsPage({
  searchParams,
}: PageProps<"/admin">) {
  await requireAdmin();
  const { deleted, page: requested } = await searchParams;
  const page = listPageSchema.parse(requested);
  const found = await listEvents(getDb(), {
    limit: EVENTS_PAGE_SIZE + 1,
    offset: (page - 1) * EVENTS_PAGE_SIZE,
  });
  const events = found.slice(0, EVENTS_PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Wydarzenia</h1>
        {(events.length > 0 || page > 1) && <NewEventButton />}
      </div>

      <StatusNotice>
        {deleted === "1" &&
          "Usunięto wydarzenie razem z jego plikami i wpisami."}
      </StatusNotice>

      {events.length === 0 && page === 1 ? (
        <Empty className="border bg-background">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <QrCode aria-hidden />
            </EmptyMedia>
            <EmptyTitle>Nie masz jeszcze wydarzeń</EmptyTitle>
            <EmptyDescription>
              Utwórz pierwsze wydarzenie, a dostaniesz link i kod QR dla gości.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <NewEventButton />
          </EmptyContent>
        </Empty>
      ) : events.length === 0 ? (
        <Empty className="border bg-background">
          <EmptyHeader>
            <EmptyTitle>Na tej stronie nie ma już wydarzeń</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline">
              <Link href={pagePath(1)}>Pokaż najnowsze</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Lista wydarzeń">
          {events.map((event) => {
            const deleting = event.deletingAt !== null;
            const expired = !deleting && expiredRetention(event);
            return (
              <li key={event.id}>
                <Card className="py-5">
                  <CardContent className="flex flex-wrap items-center gap-4">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold break-words">
                          {event.name}
                        </h2>
                        <EventStatusBadge status={event.status} />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {formatEventMeta(event)}
                      </p>
                      {deleting && (
                        <p className="text-sm font-medium text-destructive">
                          Usuwanie nie zostało dokończone.
                        </p>
                      )}
                    </div>
                    <Button
                      asChild
                      variant="outline"
                      className="w-full sm:w-auto"
                    >
                      {deleting ? (
                        <Link href={deletePath(event.id)}>
                          <Trash2 aria-hidden />
                          Dokończ usuwanie
                        </Link>
                      ) : (
                        <Link href={`/admin/events/${event.id}`}>
                          <ChartColumn aria-hidden />
                          Otwórz panel
                        </Link>
                      )}
                    </Button>
                    {expired && (
                      <div className="w-full">
                        <RetentionReminder eventId={event.id} end={expired} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {events.length > 0 && (page > 1 || found.length > EVENTS_PAGE_SIZE) && (
        <nav aria-label="Strony listy" className="flex flex-wrap gap-3">
          {page > 1 && (
            <Button asChild variant="outline">
              <Link href={pagePath(page - 1)}>Nowsze</Link>
            </Button>
          )}
          {found.length > EVENTS_PAGE_SIZE && (
            <Button asChild variant="outline">
              <Link href={pagePath(page + 1)}>Starsze</Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}
