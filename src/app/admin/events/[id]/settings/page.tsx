import { EventHeader } from "@/features/admin/components/event-header";
import { PasswordSettings } from "@/features/events/components/password-settings";
import { SettingsForm } from "@/features/events/components/settings-form";
import { loadAdminEvent } from "@/features/events/load";
import { toSettingsValues } from "@/features/events/settings";

export default async function EventSettingsPage({
  params,
}: PageProps<"/admin/events/[id]/settings">) {
  const { id } = await params;
  const { event } = await loadAdminEvent(id);
  return (
    <div className="flex flex-col gap-6">
      <EventHeader event={event} current="settings" />
      {/* Do klienta tylko pola formularza — nigdy cały rekord (passwordHash). */}
      <SettingsForm eventId={event.id} initial={toSettingsValues(event)} />
      <PasswordSettings eventId={event.id} enabled={event.hasPassword} />
    </div>
  );
}
