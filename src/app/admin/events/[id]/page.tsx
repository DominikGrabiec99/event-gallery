import type { Metadata } from "next";
import { EventHeader } from "@/features/admin/components/event-header";
import { EventOverview } from "@/features/admin/components/event-overview";
import { loadAdminEvent } from "@/features/events/load";

export const metadata: Metadata = { title: "Przegląd wydarzenia" };

export default async function EventOverviewPage({
  params,
}: PageProps<"/admin/events/[id]">) {
  const { id } = await params;
  const { event } = await loadAdminEvent(id);
  return (
    <div className="flex flex-col gap-6">
      <EventHeader event={event} current="overview" />
      <EventOverview event={event} />
    </div>
  );
}
