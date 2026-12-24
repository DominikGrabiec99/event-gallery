import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { EventHeader } from "@/features/admin/components/event-header";
import { moderationPath } from "@/features/admin/labels";
import { QrCode } from "@/features/events/components/qr-code";
import { loadAdminEvent } from "@/features/events/load";
import { readPrintBook } from "@/features/export/book";
import { GuestbookBook } from "@/features/export/components/guestbook-book";
import { GuestbookNotes } from "@/features/export/components/guestbook-notes";
import { getDb } from "@/lib/db/client";
import {
  formatEventDate,
  formatTime,
  formatWrittenAt,
} from "@/lib/format/date";
import { pluralPl } from "@/lib/format/plural";
import { getStorage } from "@/lib/storage";

export const metadata: Metadata = { title: "Księga gości do druku" };

export default async function GuestbookPrintPage({
  params,
}: PageProps<"/admin/events/[id]/guestbook/print">) {
  const { id } = await params;
  const { event, guestUrl } = await loadAdminEvent(id);
  const wishesUrl = `${guestUrl}/wishes/`;
  const book = await readPrintBook(getDb(), getStorage(), event);
  const entries = book.entries.map((entry) => ({
    ...entry,
    writtenAt: formatWrittenAt(entry.writtenAt, event.eventDate),
    qr: entry.attachment?.kind === "video" && (
      <QrCode url={`${wishesUrl}${entry.id}`} className="size-[30mm]" />
    ),
  }));
  const moderationLink = moderationPath(event.id, { type: "wishes" });

  return (
    <div>
      <style>{"@page { size: A5; margin: 12mm; }"}</style>

      <div className="mb-6 flex flex-col gap-4 print:hidden">
        <EventHeader event={event} current="export" />
        <BackLink href={`/admin/events/${event.id}/export`}>
          Wróć do eksportu
        </BackLink>
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Księga gości do druku</h2>
          <p className="text-sm text-muted-foreground">
            {entries.length}{" "}
            {pluralPl(entries.length, ["wpis", "wpisy", "wpisów"])}, stan z
            godz. {formatTime(book.readAt)}
          </p>
          {book.pending > 0 && (
            <p className="text-sm font-medium">
              Pominięte, bo czekają na akceptację: {book.pending}.{" "}
              <Link href={moderationLink} className="underline">
                Przejdź do moderacji wpisów
              </Link>
            </p>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <Empty className="flex-none border bg-background print:hidden">
          <EmptyHeader>
            <EmptyTitle>Brak widocznych wpisów</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline">
              <Link href={moderationLink}>Przejdź do moderacji</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="mb-4 print:hidden">
            <GuestbookNotes
              videoBaseUrl={
                entries.some((entry) => entry.attachment?.kind === "video")
                  ? wishesUrl
                  : null
              }
              hasPassword={event.hasPassword}
              guestbookEnabled={event.guestbookEnabled}
              settingsPath={`/admin/events/${event.id}/settings`}
            />
          </div>
          <GuestbookBook
            eventId={event.id}
            stamp={book.stamp}
            eventName={event.name}
            eventDate={event.eventDate && formatEventDate(event.eventDate)}
            entries={entries}
          />
        </>
      )}
    </div>
  );
}
