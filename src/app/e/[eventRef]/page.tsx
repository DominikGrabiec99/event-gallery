import { notFound } from "next/navigation";
import { GuestPage } from "@/features/events/components/guest-page";
import { isUploadOpen, loadGuestEvent } from "@/features/events/guest";
import { guestGalleryLabel } from "@/features/events/labels";
import { GuestNameField } from "@/components/guest/guest-name-field";
import { UploadEntry } from "@/features/upload/components/upload-entry";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { BookHeart, LayoutGrid } from "lucide-react";
import { formatEventDate } from "@/lib/format/date";

const DRAFT_MESSAGE =
  "Organizator jeszcze przygotowuje galerię. Zajrzyj tu w dniu wydarzenia.";
const CLOSED_MESSAGE =
  "Dodawanie plików zostało zakończone. Dziękujemy za wszystkie zdjęcia!";

export default async function GuestStartPage({
  params,
}: PageProps<"/e/[eventRef]">) {
  const { eventRef } = await params;
  const event = await loadGuestEvent(eventRef);
  // Nieaktualny link obsługuje layout; tu tylko zawężamy typ.
  if (!event) notFound();
  const uploadOpen = isUploadOpen(event);

  return (
    <GuestPage>
      <header className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {guestGalleryLabel(event.type)}
        </p>
        <h1 className="font-display text-[44px] leading-[1.05] tracking-tight">
          {event.name}
        </h1>
        {event.eventDate && (
          <p className="text-sm text-muted-foreground">
            {formatEventDate(event.eventDate)}
          </p>
        )}
      </header>

      <div
        aria-hidden
        className="relative h-52 overflow-hidden rounded-[20px] bg-secondary"
      >
        <div className="absolute top-7 left-7 h-37 w-33 -rotate-6 rounded-md bg-primary/15" />
        <div className="absolute top-4 left-29 h-40 w-33 rotate-3 rounded-md bg-primary/25" />
        <div className="absolute top-8 left-50 h-35 w-30 rotate-[8deg] rounded-md bg-border" />
      </div>

      {uploadOpen ? (
        <>
          <p className="leading-relaxed text-foreground/85">
            Dodaj zdjęcia i filmy z tego dnia albo zostaw życzenia w księdze
            gości. Wszyscy zobaczą je od razu.
          </p>
          <GuestNameField />
          <UploadEntry uploadPath={`/e/${eventRef}/upload`} className="mt-auto">
            <div
              className={
                event.guestbookEnabled ? "grid grid-cols-2 gap-3" : "grid"
              }
            >
              <Button asChild variant="outline" size="lg">
                <Link href={`/e/${eventRef}/gallery`}>
                  <LayoutGrid aria-hidden />
                  Galeria
                </Link>
              </Button>
              {event.guestbookEnabled && (
                <Button asChild variant="outline" size="lg">
                  <Link href={`/e/${eventRef}/wishes`}>
                    <BookHeart aria-hidden />
                    Księga gości
                  </Link>
                </Button>
              )}
            </div>
          </UploadEntry>
          <p className="text-center text-xs text-muted-foreground">
            Bez logowania · filmy do {event.maxVideoSeconds} s
          </p>
        </>
      ) : (
        <>
          <p className="leading-relaxed">
            {event.status === "draft" ? DRAFT_MESSAGE : CLOSED_MESSAGE}
          </p>
          {event.status !== "draft" && (
            <Button asChild variant="outline" size="lg" className="mt-auto">
              <Link href={`/e/${eventRef}/gallery`}>
                <LayoutGrid aria-hidden />
                Zobacz galerię
              </Link>
            </Button>
          )}
        </>
      )}
    </GuestPage>
  );
}
