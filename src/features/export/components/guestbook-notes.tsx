import Link from "next/link";
import { isLocalUrl } from "@/lib/http/origin";

/** Wskazówki do druku; przy filmach także ostrzeżenie o kodach QR. */
export function GuestbookNotes({
  videoBaseUrl,
  hasPassword,
  guestbookEnabled,
  settingsPath,
}: {
  /** Początek adresów z kodów QR; null, gdy w księdze nie ma filmów. */
  videoBaseUrl: string | null;
  hasPassword: boolean;
  guestbookEnabled: boolean;
  settingsPath: string;
}) {
  return (
    <div className="flex flex-col gap-3 text-sm print:hidden">
      <p className="text-muted-foreground">
        Najlepiej w Chrome lub Edge na komputerze: format A5, bez nagłówków i
        stopek przeglądarki.
      </p>
      {videoBaseUrl && (
        <div className="flex flex-col gap-2 rounded-md bg-secondary px-4 py-3">
          <p>
            Kody QR przy filmach działają, dopóki wydarzenie jest w sieci.
            Przestaną po zmianie linku, ukryciu lub usunięciu wpisu i po
            wyłączeniu księgi.
            {hasPassword && " Po zeskanowaniu trzeba będzie podać hasło."}
          </p>
          <p>
            Kody prowadzą do adresów zaczynających się od{" "}
            <span className="font-mono break-all">{videoBaseUrl}</span>
          </p>
          {!guestbookEnabled && (
            <p role="alert" className="font-semibold text-destructive">
              Księga gości jest wyłączona, więc kody pokażą teraz „Nie ma tego
              wpisu”. Przed drukiem{" "}
              <Link href={settingsPath} className="underline">
                włącz księgę w ustawieniach
              </Link>
              .
            </p>
          )}
          {isLocalUrl(videoBaseUrl) && (
            <p role="alert" className="font-semibold text-destructive">
              To adres lokalny. Nie drukuj tej księgi: kody nie zadziałają na
              telefonach gości.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
