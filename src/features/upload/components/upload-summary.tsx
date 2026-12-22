"use client";

import { Progress } from "@/components/ui/progress";
import { pluralPl } from "@/lib/format/plural";
import { summarizeUploads, useUploads } from "../upload-context";

export function UploadSummaryCard() {
  const { items } = useUploads();
  const summary = summarizeUploads(items);
  if (summary.total === 0) return null;
  const finished = summary.pending === 0;
  const allSent = finished && summary.done === summary.total;

  return (
    <section
      aria-label="Postęp wysyłania"
      className="flex flex-col gap-3 rounded-lg bg-secondary p-5"
    >
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-base font-semibold" aria-live="polite">
          {allSent
            ? `Wysłano wszystko (${summary.done})`
            : `Wysłano ${summary.done} z ${summary.total}`}
        </p>
        <span className="text-sm text-muted-foreground">
          {summary.percent}%
        </span>
      </div>
      <Progress
        value={summary.percent}
        aria-label="Postęp wysyłania wszystkich plików"
      />
      {summary.failed > 0 && finished ? (
        <p role="alert" className="text-sm leading-relaxed text-destructive">
          Nie udało się wysłać {summary.failed}{" "}
          {pluralPl(summary.failed, ["pliku", "plików", "plików"])}. Sprawdź
          internet i naciśnij „Ponów” przy pliku.
        </p>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {allSent
            ? "Dziękujemy! Możesz dodać kolejne zdjęcia albo filmy."
            : "Nie zamykaj tej strony, dopóki wysyłanie się nie skończy. Przy słabym zasięgu ponowimy automatycznie."}
        </p>
      )}
    </section>
  );
}
