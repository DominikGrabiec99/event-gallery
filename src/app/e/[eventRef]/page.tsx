import { withOpenEvent } from "@/features/events/components/open-event";
import { GuestPage } from "@/features/events/components/guest-page";
import { isUploadOpen } from "@/features/events/guest";
import { guestGalleryLabel } from "@/features/events/labels";
import { GuestNameField } from "@/components/guest/guest-name-field";
import { UploadEntry } from "@/features/upload/components/upload-entry";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { BookHeart, LayoutGrid } from "lucide-react";
import { PrivacyLink } from "@/features/events/components/privacy-link";
import { privacyPath } from "@/features/events/ref";
import { formatEventDate } from "@/lib/format/date";
import { describeUploadLimits, uploadLimits } from "@/lib/validation/limits";

const DRAFT_MESSAGE =
  "Organizator jeszcze przygotowuje galerię. Zajrzyj tu w dniu wydarzenia.";
const CLOSED_MESSAGE =
  "Dodawanie plików zostało zakończone. Dziękujemy za wszystkie zdjęcia!";

export default function GuestStartPage({ params }: PageProps<"/e/[eventRef]">) {
  return withOpenEvent(params, (event, eventRef) => {
    const uploadOpen = isUploadOpen(event);
    const galleryLink = (
      // Węższy odstęp: dwa przyciski obok siebie mieszczą się w jednej linii.
      <Button asChild variant="outline" size="lg" className="has-[>svg]:px-3">
        <Link href={`/e/${eventRef}/gallery`}>
          <LayoutGrid aria-hidden />
          {uploadOpen ? "Galeria" : "Zobacz galerię"}
        </Link>
      </Button>
    );
    const links = (
      <div
        className={event.guestbookEnabled ? "grid grid-cols-2 gap-3" : "grid"}
      >
        {galleryLink}
        {event.guestbookEnabled && (
          <Button
            asChild
            variant="outline"
            size="lg"
            className="has-[>svg]:px-3"
          >
            <Link href={`/e/${eventRef}/wishes`}>
              <BookHeart aria-hidden />
              Księga gości
            </Link>
          </Button>
        )}
      </div>
    );

    return (
      <GuestPage>
        <header className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {guestGalleryLabel(event.type)}
          </p>
          <h1 className="font-display text-[2.75rem] leading-[1.05] tracking-tight break-words">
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
              gości.{" "}
              {event.requireApproval
                ? "Inni zobaczą je po akceptacji organizatora."
                : "Wszyscy zobaczą je od razu."}
            </p>
            <GuestNameField />
            <UploadEntry
              uploadPath={`/e/${eventRef}/upload`}
              className="mt-auto"
            >
              {links}
            </UploadEntry>
            <p className="text-center text-xs text-muted-foreground">
              Bez logowania · {describeUploadLimits(uploadLimits(event))}
            </p>
          </>
        ) : (
          <>
            <p className="leading-relaxed">
              {event.status === "draft" ? DRAFT_MESSAGE : CLOSED_MESSAGE}
            </p>
            {event.status !== "draft" && <div className="mt-auto">{links}</div>}
          </>
        )}
        <PrivacyLink href={privacyPath(eventRef)} />
      </GuestPage>
    );
  });
}
