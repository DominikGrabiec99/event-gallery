import type { Metadata } from "next";
import { BackLink } from "@/components/ui/back-link";
import { DeleteEventPanel } from "@/features/events/components/delete-event-panel";
import { getDeletionCounts } from "@/features/admin/counts";
import { loadAdminEvent } from "@/features/events/load";
import { getDb } from "@/lib/db/client";

export const metadata: Metadata = { title: "Usuwanie wydarzenia" };

export default async function DeleteEventPage({
  params,
}: PageProps<"/admin/events/[id]/delete">) {
  const { id } = await params;
  const { event } = await loadAdminEvent(id, { allowDeleting: true });
  const { files, wishes } = await getDeletionCounts(getDb(), event.id);
  const deleting = event.deletingAt !== null;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <BackLink href={deleting ? "/admin" : `/admin/events/${event.id}`}>
        Wróć
      </BackLink>
      <h1 className="font-display text-4xl leading-tight break-words">
        Usuń wydarzenie
      </h1>
      <p className="-mt-4 break-words text-muted-foreground">{event.name}</p>
      <DeleteEventPanel
        eventId={event.id}
        eventName={event.name}
        deleting={deleting}
        files={files}
        wishes={wishes}
      />
    </div>
  );
}
