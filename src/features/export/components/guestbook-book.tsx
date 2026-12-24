"use client";

import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNotice } from "@/components/ui/status-notice";
import { PrintButton } from "@/features/events/components/print-button";
import { pluralPl } from "@/lib/format/plural";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { cn } from "@/lib/utils/cn";
import type { GalleryItem } from "@/lib/validation/gallery";
import { bookAttachments } from "../book-attachments";
import type { PhotoState } from "../book-photos";
import { useBookPhotos } from "../use-book-photos";

type Entry = {
  id: string;
  guestName: string;
  body: string;
  /** Sformatowane na serwerze (bez różnic ICU przy hydratacji). */
  writtenAt: string;
  attachment: GalleryItem | null;
  /** Kod QR do strony wpisu (tylko filmy). */
  qr: React.ReactNode;
};

/** Dopełniacz: „z 1 zdjęcia”, „z 5 zdjęć”. */
const ofPhotos = (count: number) =>
  `${count} ${pluralPl(count, ["zdjęcia", "zdjęć", "zdjęć"])}`;
const ofFrames = (count: number) =>
  `${count} ${pluralPl(count, ["klatki filmu", "klatek filmów", "klatek filmów"])}`;

type Progress = ReturnType<typeof useBookPhotos>["progress"];

/** „Wszystkie…” tylko wtedy, gdy niczego nie brakuje i nic nie jest gorsze. */
function progressText({ photos, videos, clean }: Progress): string | false {
  if (photos.total + videos.total === 0) return false;
  if (clean) {
    return photos.total
      ? "Wszystkie zdjęcia przygotowane."
      : "Wszystkie klatki filmów przygotowane.";
  }
  const parts = [
    photos.total > 0 && `${photos.done} z ${ofPhotos(photos.total)}`,
    videos.total > 0 && `${videos.done} z ${ofFrames(videos.total)}`,
  ];
  return `Przygotowano ${parts.filter(Boolean).join(" i ")}`;
}

/** Wygląd kartki na ekranie; w druku sam układ. */
const sheet =
  "mx-auto w-full max-w-[148mm] border bg-background shadow-sm print:max-w-none print:border-0 print:shadow-none";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex min-h-[30mm] items-center justify-center rounded-sm border border-dashed p-4 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function Picture({
  file,
  state,
  alt,
  className,
  onDecoded,
  onBroken,
}: {
  file: GalleryItem;
  state: PhotoState | undefined;
  alt: string;
  className: string;
  onDecoded: (id: string, src: string, lowQuality: boolean) => void;
  onBroken: (id: string) => void;
}) {
  if (state?.status === "failed") {
    return <Frame>Nie udało się wczytać zdjęcia.</Frame>;
  }
  if (state?.status === "unavailable") {
    return (
      <Frame>
        {file.kind === "video"
          ? "Film bez podglądu."
          : "Tego zdjęcia nie da się tu wydrukować. Jest w paczce ZIP."}
      </Frame>
    );
  }
  if (!state || state.status === "loading") {
    return <Skeleton className="h-[40mm] w-full" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- pomniejszona kopia (blob URL)
    <img
      src={state.src}
      alt={alt}
      className={cn("mx-auto block h-auto w-auto rounded-sm", className)}
      onLoad={(event) => {
        if (state.status === "ready") return;
        event.currentTarget.decode().then(
          () => onDecoded(file.id, state.src, state.lowQuality),
          () => onBroken(file.id),
        );
      }}
      onError={() => onBroken(file.id)}
    />
  );
}

export function GuestbookBook({
  eventId,
  stamp,
  eventName,
  eventDate,
  entries,
}: {
  eventId: string;
  stamp: string;
  eventName: string;
  eventDate: string | null;
  entries: Entry[];
}) {
  const files = useMemo(() => bookAttachments(entries), [entries]);
  const {
    states,
    progress,
    retry,
    retrying,
    retryError,
    stale,
    markDecoded,
    markBroken,
  } = useBookPhotos(eventId, files, stamp);
  const hydrated = useClientValue(() => true, false);
  /** Świadomy wydruk z ramkami zamiast brakujących zdjęć. */
  const [forced, setForced] = useState(false);
  const { photos, videos, pending, failed } = progress;
  const loaded = hydrated && pending === 0 && !retrying && !stale;
  const complete = loaded && failed.length === 0;
  const printable = complete || (loaded && forced);

  const authors = (ids: string[]) =>
    entries
      .filter((entry) => ids.includes(entry.attachment?.id ?? ""))
      .map((entry) => entry.guestName)
      .join(", ");
  /** Zdjęcia, których nie ma w pełnej jakości; błąd mógł być przejściowy. */
  const weak = [...photos.lowQuality, ...photos.unavailable];
  const again = (ids: string[]) => {
    setForced(false);
    void retry(ids);
  };

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 print:hidden">
        <PrintButton
          size="lg"
          className="self-stretch sm:self-start"
          disabled={!complete}
        >
          Drukuj / zapisz jako PDF
        </PrintButton>
        {stale ? (
          <div className="flex flex-col gap-3 sm:items-start">
            <FormError>
              Wpisy zmieniły się od wczytania strony. Odśwież ją przed drukiem.
            </FormError>
            <Button onClick={() => window.location.reload()}>
              Odśwież stronę
            </Button>
          </div>
        ) : (
          <>
            <StatusNotice>{progressText(progress)}</StatusNotice>
            {photos.lowQuality.length > 0 && (
              <p className="text-sm font-medium">
                Tylko mała miniatura, słaba jakość w druku (
                {photos.lowQuality.length}): {authors(photos.lowQuality)}.
              </p>
            )}
            {photos.unavailable.length > 0 && (
              <p className="text-sm font-medium">
                Bez zdjęcia, w księdze będzie ramka ({photos.unavailable.length}
                ): {authors(photos.unavailable)}.
              </p>
            )}
            {videos.unavailable.length > 0 && (
              <p className="text-sm font-medium">
                Filmy bez klatki, zostaje sam kod QR (
                {videos.unavailable.length}): {authors(videos.unavailable)}.
              </p>
            )}
            {weak.length > 0 && pending === 0 && (
              <Button
                variant="outline"
                className="self-stretch sm:self-start"
                disabled={retrying}
                onClick={() => again(weak)}
              >
                Spróbuj jeszcze raz w pełnej jakości
              </Button>
            )}
            <FormError>{retryError}</FormError>
            {failed.length > 0 && pending === 0 && (
              <div className="flex flex-col gap-3 sm:items-start">
                <FormError>
                  Nie udało się wczytać{" "}
                  {[
                    photos.failed.length > 0 && ofPhotos(photos.failed.length),
                    videos.failed.length > 0 && ofFrames(videos.failed.length),
                  ]
                    .filter(Boolean)
                    .join(" i ")}
                  .
                </FormError>
                <Button disabled={retrying} onClick={() => again(failed)}>
                  Spróbuj ponownie
                </Button>
                <Button
                  variant="outline"
                  disabled={retrying}
                  onClick={() => {
                    flushSync(() => setForced(true));
                    window.print();
                  }}
                >
                  Drukuj mimo to
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {!printable && (
        <p className="hidden print:block">
          Księga nie jest jeszcze gotowa do druku. Wróć na stronę i sprawdź
          komunikaty nad podglądem.
        </p>
      )}

      <div
        className={cn(
          "space-y-4 print:space-y-0",
          !printable && "print:hidden",
        )}
      >
        <section
          aria-label="Strona tytułowa"
          className={cn(
            sheet,
            "flex aspect-[148/210] flex-col items-center justify-center gap-5 p-8 text-center print:aspect-auto print:h-[170mm] print:break-after-page print:p-0",
          )}
        >
          <p className="text-xs font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            Księga gości
          </p>
          <h2 className="max-w-full font-display text-5xl leading-tight text-balance break-words">
            {eventName}
          </h2>
          <div aria-hidden className="w-16 border-t-2 border-primary" />
          {eventDate && <p className="text-base">{eventDate}</p>}
        </section>

        {entries.map((entry) => (
          <article
            key={entry.id}
            aria-label={`Wpis: ${entry.guestName}`}
            className={cn(
              sheet,
              "min-w-0 p-5 sm:p-[10mm] print:mb-[3mm] print:break-inside-avoid print:p-0 print:after:mx-auto print:after:mt-[3mm] print:after:block print:after:w-[12mm] print:after:border-t print:after:border-primary print:last:mb-0 print:last:after:hidden",
            )}
          >
            <header className="mb-2 flex break-after-avoid flex-wrap items-baseline justify-between gap-x-3">
              <h3 className="min-w-0 font-semibold break-words">
                {entry.guestName}
              </h3>
              <p className="text-xs text-muted-foreground">{entry.writtenAt}</p>
            </header>
            <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-line [orphans:3] [widows:3] print:text-[11pt]">
              {entry.body}
            </p>
            {entry.attachment &&
              photos.lowQuality.includes(entry.attachment.id) && (
                <p className="mt-2 text-xs font-medium text-destructive print:hidden">
                  Słaba jakość: w druku będzie tylko mała miniatura.
                </p>
              )}
            {entry.attachment?.kind === "photo" && (
              <figure className="mt-3 break-inside-avoid print:mt-[2mm]">
                <Picture
                  file={entry.attachment}
                  state={states[entry.attachment.id]}
                  alt={`Zdjęcie od ${entry.guestName}`}
                  className="max-h-[65mm] max-w-full"
                  onDecoded={markDecoded}
                  onBroken={markBroken}
                />
              </figure>
            )}
            {entry.attachment?.kind === "video" && (
              <figure className="mt-3 flex break-inside-avoid flex-wrap items-center justify-center gap-[6mm]">
                <div className="max-w-[75mm] min-w-[40mm]">
                  <Picture
                    file={entry.attachment}
                    state={states[entry.attachment.id]}
                    alt={`Klatka z filmu od ${entry.guestName}`}
                    className="max-h-[55mm] max-w-full"
                    onDecoded={markDecoded}
                    onBroken={markBroken}
                  />
                </div>
                <figcaption className="flex w-[36mm] flex-col items-center gap-1 text-center">
                  <span className="bg-white p-[1mm]">{entry.qr}</span>
                  <span className="text-xs">Zeskanuj, żeby obejrzeć film</span>
                </figcaption>
              </figure>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
