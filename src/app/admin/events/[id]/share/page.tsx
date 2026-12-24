import type { Metadata } from "next";
import { ExternalLink, Printer } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/components/action-form";
import { EventHeader } from "@/features/admin/components/event-header";
import { activateEventAction } from "@/features/events/actions";
import { CopyLinkButton } from "@/features/events/components/copy-link-button";
import { DownloadQrButton } from "@/features/events/components/download-qr-button";
import { QrCode } from "@/features/events/components/qr-code";
import { RotateTokenDialog } from "@/features/events/components/rotate-token-dialog";
import { loadAdminEvent } from "@/features/events/load";

export const metadata: Metadata = { title: "Udostępnianie" };

export default async function EventSharePage({
  params,
}: PageProps<"/admin/events/[id]/share">) {
  const { id } = await params;
  const { event, guestUrl } = await loadAdminEvent(id);

  return (
    <div className="flex flex-col gap-6">
      <EventHeader event={event} current="share" />

      {event.status === "draft" && (
        <Card className="border-primary/30 py-5">
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm">
              Wydarzenie jest szkicem — goście zobaczą stronę, ale nie dodadzą
              jeszcze zdjęć.
            </p>
            <ActionForm action={activateEventAction}>
              <input type="hidden" name="id" value={event.id} />
              <SubmitButton pendingLabel="Aktywowanie…">
                Aktywuj wydarzenie
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}

      {event.hasPassword && (
        <Card className="border-primary/30 py-5">
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm">Wydarzenie ma hasło, przekaż je gościom.</p>
            <Button asChild variant="outline">
              <Link href={`/admin/events/${event.id}/settings`}>
                Ustawienia hasła
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {!event.organizerContact && (
        <Card className="border-primary/30 py-5">
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm">
              Goście nie mają do Ciebie kontaktu, np. w sprawie usunięcia
              zdjęcia.
            </p>
            <Button asChild variant="outline">
              <Link href={`/admin/events/${event.id}/settings`}>
                Dodaj kontakt dla gości
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="flex flex-col gap-8 md:flex-row md:items-start">
          <QrCode
            url={guestUrl}
            className="mx-auto aspect-square w-56 max-w-full md:mx-0 md:shrink-0"
          />

          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">Link dla gości</h2>
              <p
                className="rounded-md border bg-muted px-4 py-3 font-mono text-sm break-all select-all"
                data-testid="guest-link"
              >
                {guestUrl}
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <CopyLinkButton url={guestUrl} />
              <DownloadQrButton
                url={guestUrl}
                fileName={`qr-${event.slug}.png`}
              />
              <Button asChild variant="outline">
                <Link href={`/admin/events/${event.id}/print`}>
                  <Printer aria-hidden />
                  Karteczki na stoły
                </Link>
              </Button>
              <Button asChild variant="ghost">
                <a href={guestUrl} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden />
                  Otwórz jak gość
                </a>
              </Button>
            </div>

            <div className="flex flex-col gap-2 border-t pt-5">
              <RotateTokenDialog eventId={event.id} />
              <p className="text-sm text-muted-foreground">
                Użyj, jeśli link trafił do niepowołanych osób. Stare kody QR
                przestaną działać.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
