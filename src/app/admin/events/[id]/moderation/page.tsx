import type { Metadata } from "next";
import { EventHeader } from "@/features/admin/components/event-header";
import { ModerationView } from "@/features/admin/components/moderation-view";
import { loadAdminEvent } from "@/features/events/load";

export const metadata: Metadata = { title: "Moderacja" };

export default async function EventModerationPage({
  params,
  searchParams,
}: PageProps<"/admin/events/[id]/moderation">) {
  const { id } = await params;
  const { event } = await loadAdminEvent(id);
  return (
    <div className="flex flex-col gap-6">
      <EventHeader event={event} current="moderation" />
      <ModerationView event={event} searchParams={await searchParams} />
    </div>
  );
}
