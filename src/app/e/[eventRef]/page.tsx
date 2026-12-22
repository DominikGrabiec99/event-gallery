import type { Metadata } from "next";
import { getEventByToken } from "@/features/events/queries";
import { parseEventRef } from "@/features/events/ref";
import { getDb } from "@/lib/db/client";
import { formatEventDate } from "@/lib/format/date";

export const metadata: Metadata = { robots: { index: false } };

const STATUS_MESSAGES = {
  draft:
    "Organizator jeszcze przygotowuje galerię. Zajrzyj tu w dniu wydarzenia.",
  active:
    "Galeria jest gotowa. Już wkrótce dodasz tu zdjęcia, filmy i życzenia.",
  closed: "Dodawanie zostało zakończone. Dziękujemy za wszystkie zdjęcia!",
} as const;

export default async function GuestEventPage({
  params,
}: PageProps<"/e/[eventRef]">) {
  const { eventRef } = await params;
  const token = parseEventRef(eventRef);
  const event = token ? await getEventByToken(getDb(), token) : null;

  if (!event) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 py-12">
        <h1 className="font-display text-4xl leading-tight">
          Ten link jest nieaktualny
        </h1>
        <p className="leading-relaxed text-muted-foreground">
          Możliwe, że organizator wygenerował nowy link. Poproś go o aktualny
          kod QR albo link do galerii.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-3 px-6 py-12">
      <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        Galeria wydarzenia
      </p>
      <h1 className="font-display text-5xl leading-none">{event.name}</h1>
      {event.eventDate && (
        <p className="text-sm text-muted-foreground">
          {formatEventDate(event.eventDate)}
        </p>
      )}
      <p className="mt-6 leading-relaxed">{STATUS_MESSAGES[event.status]}</p>
    </main>
  );
}
