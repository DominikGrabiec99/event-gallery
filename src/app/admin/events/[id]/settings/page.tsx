import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EventHeader } from "@/features/admin/components/event-header";
import { deletePath } from "@/features/admin/labels";
import { PasswordSettings } from "@/features/events/components/password-settings";
import { SettingsForm } from "@/features/events/components/settings-form";
import { loadAdminEvent } from "@/features/events/load";
import { toSettingsValues } from "@/features/events/settings";

export const metadata: Metadata = { title: "Ustawienia" };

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
      <section
        aria-labelledby="delete-heading"
        className="flex max-w-2xl flex-col gap-3 border-t pt-6"
      >
        <h2 id="delete-heading" className="text-lg font-semibold">
          Usuwanie wydarzenia
        </h2>
        <p className="text-sm text-muted-foreground">
          Kasuje wszystkie zdjęcia, filmy i wpisy. Najpierw pobierz je w
          zakładce Eksport.
        </p>
        <Button asChild variant="outline" className="self-start">
          <Link href={deletePath(event.id)}>
            <Trash2 aria-hidden />
            Usuń wydarzenie
          </Link>
        </Button>
      </section>
    </div>
  );
}
