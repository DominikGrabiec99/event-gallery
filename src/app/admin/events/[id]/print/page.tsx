import type { Metadata } from "next";
import { BackLink } from "@/components/ui/back-link";
import { PrintButton } from "@/features/events/components/print-button";
import { QrCode } from "@/features/events/components/qr-code";
import { loadAdminEvent } from "@/features/events/load";
import { formatEventDate } from "@/lib/format/date";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Karteczki na stoły" };

export default async function EventPrintPage({
  params,
}: PageProps<"/admin/events/[id]/print">) {
  const { id } = await params;
  const { event, guestUrl } = await loadAdminEvent(id);
  // Długa nazwa zawija się na kilka linii, więc reszta musi się ścieśnić.
  const longName = event.name.length > 30;

  return (
    <div className="flex flex-col items-center gap-6">
      {/* Jedna karteczka A6 na stronę; liczbę kopii ustawia się w oknie drukowania. */}
      {/* Wymiary zamiast nazwy „A6”, której Chrome nie zna. */}
      <style>{"@page { size: 105mm 148mm; margin: 0; }"}</style>

      <div className="flex w-full flex-wrap items-center justify-between gap-4 print:hidden">
        <BackLink href={`/admin/events/${event.id}/share`}>
          Wróć do linku i QR
        </BackLink>
        <PrintButton />
      </div>
      <p className="text-sm text-muted-foreground print:hidden">
        Podgląd karteczki w formacie A6. Liczbę kopii ustawisz w oknie
        drukowania.
      </p>

      <article
        className={cn(
          "flex h-[148mm] w-[105mm] flex-col items-center justify-center gap-5 border bg-background p-[10mm] text-center shadow-sm print:border-0 print:shadow-none",
          longName && "gap-3 p-[8mm]",
        )}
      >
        <h1
          className={cn(
            "max-w-full font-display text-3xl leading-tight break-words",
            longName && "text-2xl leading-tight",
          )}
        >
          {event.name}
        </h1>
        {event.eventDate && (
          <p className="text-sm text-muted-foreground">
            {formatEventDate(event.eventDate)}
          </p>
        )}
        <QrCode
          url={guestUrl}
          className={cn("size-[60mm] shrink-0", longName && "size-[52mm]")}
        />
        <p className="text-base leading-snug">
          Zeskanuj kod telefonem i dodaj swoje zdjęcia, filmy oraz życzenia.
        </p>
        {event.hasPassword && (
          <p className="text-sm font-medium">
            Potrzebne będzie hasło od organizatora.
          </p>
        )}
        <p className="text-xs break-all text-muted-foreground">{guestUrl}</p>
      </article>
    </div>
  );
}
