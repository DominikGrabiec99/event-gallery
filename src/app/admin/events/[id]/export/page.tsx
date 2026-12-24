import type { Metadata } from "next";
import { BookHeart } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EventHeader } from "@/features/admin/components/event-header";
import { loadAdminEvent } from "@/features/events/load";
import { ExportPanel } from "@/features/export/components/export-panel";
import { downloadLimits } from "@/lib/validation/limits";

export const metadata: Metadata = { title: "Eksport" };

export default async function EventExportPage({
  params,
}: PageProps<"/admin/events/[id]/export">) {
  const { id } = await params;
  const { event } = await loadAdminEvent(id);
  return (
    <div className="flex flex-col gap-6">
      <EventHeader event={event} current="export" />
      <Button asChild variant="outline" className="self-stretch sm:self-start">
        <Link href={`/admin/events/${event.id}/guestbook/print`}>
          <BookHeart aria-hidden />
          Księga gości do druku
        </Link>
      </Button>
      <ExportPanel
        eventId={event.id}
        eventSlug={event.slug}
        limits={downloadLimits(event)}
      />
    </div>
  );
}
