"use client";

import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormError } from "@/components/ui/field-error";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/lib/format/bytes";
import { formatFileCount, pluralPl } from "@/lib/format/plural";
import { useReturnFocus } from "@/lib/hooks/use-return-focus";
import type { DownloadMode } from "../capabilities";
import { summarizeJob } from "../job";
import { useDownloadJob } from "../use-download-job";

const files = formatFileCount;
const filesGenitive = (count: number) =>
  `${count} ${pluralPl(count, ["pliku", "plików", "plików"])}`;

type Action = { label: string; onClick(): void; disabled?: boolean };

const retryFailedAction = (count: number, onClick: () => void): Action => ({
  label: `Ponów ${count} ${pluralPl(count, ["nieudany", "nieudane", "nieudanych"])}`,
  onClick,
});

/** Okno pobierania: jeden główny przycisk zależny od etapu; zamknięcie anuluje. */
export function DownloadDialog({
  onClose,
  ...options
}: {
  token: string;
  eventSlug: string;
  mediaIds: string[];
  preferredMode: DownloadMode;
  /** `completed` = gość zobaczył stan końcowy. */
  onClose(completed: boolean): void;
}) {
  const download = useDownloadJob(options);
  const returnFocus = useReturnFocus();
  const { job, mode } = download;
  const summary = summarizeJob(job);
  const { pack } = summary;
  const working = job.stage === "working";
  const done = job.stage === "done";
  const multipart = job.packs.length > 1;
  // W trakcie pobierania i z plikami gotowymi do zapisu przypadkowe tapnięcie
  // obok okna albo Esc nie może go zamknąć („Anuluj” działa zawsze).
  const locked =
    working || (mode === "share" && !done && pack.readyIds.length > 0);
  const keepOpen = (event: Event) => {
    if (locked) event.preventDefault();
  };

  let status = "";
  /** Licznik postępu — poza `aria-live`, żeby czytnik nie czytał każdej zmiany. */
  let progress = "";
  let percent: number | null = null;
  let primary: Action | null = null;
  let secondary: Action | null = null;
  let problem = job.error;

  if (job.stage === "requesting") {
    status = "Przygotowywanie listy plików…";
  } else if (job.stage === "error") {
    if (job.retryable) {
      primary = { label: "Spróbuj ponownie", onClick: download.retryList };
    }
  } else if (done) {
    primary = { label: "Gotowe", onClick: () => onClose(true) };
    const failed = summary.failedIds.length;
    if (mode === "zip") {
      status = `Pobrano ${multipart ? "paczki" : "paczkę"} ZIP (${files(summary.saved)})`;
      if (failed > 0) {
        problem = `Nie udało się dodać ${filesGenitive(failed)}.`;
        secondary = {
          label: "Pobierz brakujące jako ZIP",
          onClick: download.downloadMissingZip,
        };
      }
    } else {
      status =
        mode === "share"
          ? `Gotowe — zapisano ${files(summary.saved)}`
          : `Rozpoczęto pobieranie: ${files(summary.saved)}`;
      if (failed > 0) {
        problem = `Nie udało się zapisać ${filesGenitive(failed)}.`;
      }
    }
  } else if (mode === "share") {
    const failed = pack.failedIds.length;
    const ready = pack.readyIds.length;
    if (working) {
      status = "Trwa pobieranie…";
      progress = `${pack.finished} z ${pack.files.length}`;
      percent = (pack.finished / Math.max(1, pack.files.length)) * 100;
    } else if (ready > 0) {
      status = `Przygotowane: ${files(ready)}. Naciśnij „Zapisz” i wybierz zapis zdjęć.`;
      primary = {
        label: `Zapisz ${ready}`,
        onClick: download.share,
        disabled: download.sharing,
      };
      if (failed > 0) {
        secondary = retryFailedAction(failed, download.retryPrepare);
      }
    } else if (failed > 0) {
      primary = retryFailedAction(failed, download.retryPrepare);
      secondary = { label: "Pomiń nieudane", onClick: download.skipFailed };
    } else {
      status = `Najpierw pobierzemy pliki, potem zapiszesz je w telefonie.`;
      primary = { label: "Przygotuj", onClick: download.prepare };
    }
    if (failed > 0 && !working) {
      problem ??= `Nie udało się pobrać ${filesGenitive(failed)}.`;
    }
  } else if (mode === "zip") {
    if (working) {
      status = "Trwa pobieranie…";
      progress = `${formatBytes(job.bytes)} z ${formatBytes(pack.sizeBytes)}`;
      percent = Math.min(100, (job.bytes / Math.max(1, pack.sizeBytes)) * 100);
    } else {
      status = `Paczka ZIP: ${files(pack.files.length)}, ${formatBytes(pack.sizeBytes)}.`;
      primary = {
        label: job.error
          ? "Spróbuj ponownie"
          : multipart
            ? `Pobierz część ${job.packIndex + 1} z ${job.packs.length}`
            : "Pobierz ZIP",
        onClick: download.downloadZipPart,
      };
    }
  } else if (working) {
    status = "Trwa pobieranie…";
    progress = `${summary.saved} z ${summary.total}`;
    percent = (summary.saved / Math.max(1, summary.total)) * 100;
  } else {
    status =
      "Pliki pobiorą się po kolei. Jeśli przeglądarka zapyta o pobieranie wielu plików, zezwól.";
    primary = {
      label: `Pobierz ${files(pack.files.length)}`,
      onClick: download.downloadFiles,
    };
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose(done)}>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={returnFocus}
        onInteractOutside={keepOpen}
        onEscapeKeyDown={keepOpen}
      >
        <DialogHeader>
          <DialogTitle>Pobieranie plików</DialogTitle>
          <DialogDescription>
            {mode === "share" && multipart
              ? `Paczka ${job.packIndex + 1} z ${job.packs.length}`
              : files(summary.total || options.mediaIds.length)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          {job.stage === "requesting" && (
            <LoaderCircle
              aria-hidden
              className="size-6 animate-spin self-center"
            />
          )}
          <div className="flex flex-col gap-3" aria-live="polite">
            {status && <p>{status}</p>}
            {job.missing > 0 && job.stage !== "error" && (
              <p className="text-muted-foreground">
                Pominięto {job.missing}{" "}
                {pluralPl(job.missing, [
                  "plik usunięty",
                  "pliki usunięte",
                  "plików usuniętych",
                ])}{" "}
                z galerii.
              </p>
            )}
            {job.notice && <p className="font-medium">{job.notice}</p>}
          </div>
          {progress && <p className="text-muted-foreground">{progress}</p>}
          {percent !== null && (
            <Progress value={percent} aria-label="Postęp pobierania" />
          )}
          <FormError>{problem}</FormError>
        </div>

        <DialogFooter className="flex-col sm:flex-col">
          {primary && (
            <Button
              size="lg"
              disabled={primary.disabled}
              onClick={primary.onClick}
            >
              {primary.label}
            </Button>
          )}
          {secondary && (
            <Button variant="outline" onClick={secondary.onClick}>
              {secondary.label}
            </Button>
          )}
          {!done && (
            <Button variant="ghost" onClick={() => onClose(false)}>
              {job.stage === "error" ? "Zamknij" : "Anuluj"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
