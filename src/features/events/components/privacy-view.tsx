import { BackLink } from "@/components/ui/back-link";
import { formatMonthCount } from "@/lib/format/plural";
import { contactHref } from "@/lib/validation/contact";
import type { EventNotice } from "../access";
import { guestGalleryLabel } from "../labels";
import { GuestPage } from "./guest-page";

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Contact({ contact, locked }: Pick<EventNotice, "contact" | "locked">) {
  if (contact) {
    return (
      <a
        href={contactHref(contact)}
        className="inline-flex min-h-11 items-center self-start break-all underline underline-offset-4"
      >
        {contact}
      </a>
    );
  }
  return (
    <p>
      {locked
        ? "Jeśli organizator podał kontakt, zobaczysz go tu po wpisaniu hasła."
        : "Skontaktuj się z organizatorem wydarzenia."}
    </p>
  );
}

/**
 * Informacja dla gości. Każde zdanie opisuje to, co robi aplikacja: zmieniając
 * zapis lub usuwanie danych, popraw też ten tekst.
 */
export function PrivacyView({
  notice,
  backHref,
}: {
  notice: EventNotice;
  backHref: string;
}) {
  return (
    <GuestPage>
      <BackLink href={backHref}>Wróć</BackLink>
      <header className="-mt-3 flex flex-col gap-1.5">
        <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {guestGalleryLabel(notice.type)}
        </p>
        <h1 className="font-display text-4xl leading-tight">
          Twoje zdjęcia i dane
        </h1>
        <p className="text-sm break-words text-muted-foreground">
          {notice.name}
        </p>
      </header>

      <div className="flex flex-col gap-5 leading-relaxed">
        <Section title="Kto to zobaczy">
          <p>
            Zdjęcia, filmy i życzenia widzą osoby, które mają link do tego
            wydarzenia (i hasło, jeśli jest ustawione). Organizator może
            najpierw je zatwierdzać. Jeśli plik dotarł w całości, ale wysyłka
            nie została potwierdzona, może go zobaczyć organizator. Pamiętaj, że
            każdy, kto coś widzi, może zrobić sobie kopię, np. zrzutem ekranu,
            także gdy pobieranie jest wyłączone.
          </p>
        </Section>

        <Section title="Co zapisujemy">
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              Plik w oryginale, razem z informacjami dodanymi przez telefon.
              Mogą to być data i miejsce zrobienia zdjęcia. Może je odczytać
              każdy, kto otworzy lub pobierze plik. Jeśli tego nie chcesz, usuń
              lokalizację ze zdjęcia przed dodaniem.
            </li>
            <li>Treść życzeń i czas dodania.</li>
            <li>
              Imię, jeśli je podasz. Organizator widzi je zawsze. Przy zdjęciach
              i filmach może je ukryć przed gośćmi, a pod życzeniami jest
              widoczne zawsze.
            </li>
            <li>
              Losowy numer Twojej przeglądarki, po którym poznajemy Twoje pliki.
            </li>
            <li>
              Skrót adresu sieci zamiast samego adresu. Służy do ograniczania
              liczby wysyłek i prób wpisania hasła.
            </li>
          </ul>
        </Section>

        <Section title="Gdzie są pliki">
          <p>
            Zdjęcia, filmy, życzenia i pozostałe dane zapisujemy na serwerach
            Cloudflare w Unii Europejskiej. Cloudflare obsługuje połączenie ze
            stroną, więc widzi adres Twojej sieci.
          </p>
        </Section>

        <Section title="Co zostaje w Twoim telefonie">
          <p>
            Imię, numer przeglądarki, niedokończone życzenia i niewysłane pliki.
            Pliki znikają stąd po wysłaniu. Niewysłane kasujemy po 30 dniach,
            przy następnym otwarciu strony wydarzenia. Po wpisaniu hasła
            zapisujemy ciasteczko na 30 dni. Jeśli usuniesz niewysłany plik bez
            internetu, zapamiętujemy to, żeby dokończyć usuwanie po powrocie
            sieci. Nie używamy reklam ani narzędzi śledzących.
          </p>
        </Section>

        <Section title="Jak usunąć">
          <p>
            Swoje zdjęcie lub film z galerii usuniesz w galerii, w zakładce
            „Moje”, w tej samej przeglądarce. Życzenia możesz poprawić lub
            usunąć przez 15 minut. O resztę, także o zdjęcie, na którym jesteś,
            poproś organizatora. Nie cofniemy kopii, które ktoś już pobrał.
          </p>
        </Section>

        <Section title="Jak długo">
          <p>
            Organizator planuje trzymać pliki przez{" "}
            {formatMonthCount(notice.retentionMonths)} po wydarzeniu i usuwa je
            sam. Zdjęć, filmów i życzeń nie kasujemy automatycznie. Wysyłki,
            które nie dotarły w całości, usuwamy po 45 dniach.
          </p>
        </Section>

        <Section title="Kontakt">
          <Contact contact={notice.contact} locked={notice.locked} />
        </Section>
      </div>
    </GuestPage>
  );
}
