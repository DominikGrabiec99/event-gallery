"use client";

import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNotice } from "@/components/ui/status-notice";
import { callAction } from "@/features/admin/call-action";
import { useCleanup } from "@/features/admin/use-cleanup";
import {
  describeOutsideExport,
  hasOutsideExport,
} from "@/features/export/coverage";
import { clearSavedPacks } from "@/features/export/saved-packs";
import {
  isExportConfirmed,
  useExportCheck,
  type ExportCheckState,
} from "@/features/export/use-export-check";
import { formatFileCount, pluralPl } from "@/lib/format/plural";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import { useBeforeUnloadWarning } from "@/lib/hooks/use-before-unload-warning";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { useSteppedAction } from "@/lib/hooks/use-stepped-action";
import { deleteEventSchema, sameEventName } from "@/lib/validation/events";
import { purgeEventStepAction, startEventDeletionAction } from "../actions";
import { CheckboxField } from "./checkbox-field";
import { RecoverOutside } from "./recover-outside";

function ExportStatus({
  state,
  empty,
  onRetry,
}: {
  state: ExportCheckState;
  /** Nie ma plików ani wpisów. */
  empty: boolean;
  onRetry: () => void;
}) {
  if (state.status === "checking") {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <p className="text-sm">Sprawdzamy, co zostało pobrane…</p>
        <Skeleton className="h-6 w-full" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="flex flex-col items-start gap-2">
        <FormError>Nie udało się sprawdzić, co zostało pobrane.</FormError>
        <FormError>{state.message}</FormError>
        <Button type="button" variant="outline" onClick={onRetry}>
          Spróbuj ponownie
        </Button>
      </div>
    );
  }
  const { missing, wishesMissing, unconfirmed, outside } = state;
  const hasOutside = hasOutsideExport(outside);
  const complete = missing === 0 && !wishesMissing && !hasOutside;
  return (
    <div className="flex flex-col items-start gap-2">
      <div
        role="status"
        aria-label="Stan eksportu"
        className="flex flex-col gap-1 text-sm font-medium"
      >
        {missing > 0 && (
          <p className="text-destructive">
            Brakuje w pobranych paczkach: {formatFileCount(missing)}.
          </p>
        )}
        {wishesMissing && (
          <p className="text-destructive">
            Spis wpisów nie został pobrany albo jest nieaktualny.
          </p>
        )}
        {hasOutside && (
          <p className="text-destructive">
            Tego nie ma w eksporcie: {describeOutsideExport(outside)}.
          </p>
        )}
        {complete && (
          <p>
            {empty
              ? "Nie ma czego pobierać."
              : unconfirmed
                ? "Przekazano do pobrania. Przeglądarka nie potwierdza zapisu."
                : "Komplet: wszystko jest w pobranych paczkach."}
          </p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Wiemy tylko o paczkach pobranych w tej przeglądarce. Sprawdź, czy
        otwierają się na dysku.
      </p>
      <Button type="button" variant="ghost" onClick={onRetry}>
        Sprawdź ponownie
      </Button>
    </div>
  );
}

/**
 * Usuwanie wydarzenia: stan eksportu, przepisana nazwa i świadome
 * potwierdzenie, potem usuwanie porcjami z możliwością dokończenia.
 */
export function DeleteEventPanel({
  eventId,
  eventName,
  deleting,
  files,
  wishes,
}: {
  eventId: string;
  eventName: string;
  /** Usuwanie już się zaczęło (np. przerwane zamknięciem karty). */
  deleting: boolean;
  files: number;
  wishes: number;
}) {
  const router = useRouter();
  const hydrated = useClientValue(() => true, false);
  const [started, setStarted] = useState(deleting);
  const [done, setDone] = useState(false);
  const [removed, setRemoved] = useState(0);
  const [name, setName] = useState("");
  /** Stan eksportu, przy którym zaznaczono potwierdzenie. */
  const [acknowledgedFor, setAcknowledgedFor] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const exportCheck = useExportCheck(eventId, !started && !deleting);
  const submission = useAsyncAction();
  const recovery = useCleanup(eventId, true);
  const purge = useSteppedAction(async () => {
    const step = await callAction(() => purgeEventStepAction(eventId));
    setRemoved((total) => total + step.removed);
    return step;
  });
  useBeforeUnloadWarning(purge.running);

  async function finish() {
    if (!(await purge.run())) return;
    setDone(true);
    clearSavedPacks(eventId);
    router.replace("/admin?deleted=1");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = deleteEventSchema.safeParse({ id: eventId, name });
    const mismatch = !sameEventName(name, eventName);
    setNameError(
      parsed.error?.issues[0].message ??
        (mismatch ? "Nazwa się nie zgadza." : undefined),
    );
    if (!parsed.success || mismatch) return;
    await submission.run(async () => {
      // Od ostatniego sprawdzenia goście mogli coś dodać.
      const fresh = await exportCheck.check();
      // Zmiana liczb unieważnia potwierdzenie.
      if (
        !isExportConfirmed(fresh) &&
        acknowledgedFor !== JSON.stringify(fresh)
      ) {
        throw new Error(
          "Nie mamy potwierdzonego kompletu. Pobierz brakujące rzeczy albo zaznacz, że rozumiesz skutki.",
        );
      }
      await callAction(() => startEventDeletionAction(parsed.data));
      setStarted(true);
      await finish();
    });
  }

  if (done) {
    return (
      <StatusNotice>Usunięto wydarzenie. Przechodzimy do listy…</StatusNotice>
    );
  }

  if (purge.running) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-xl border p-4">
        <p className="font-semibold">Usuwamy pliki i wpisy…</p>
        <p className="text-sm">Skasowane elementy: {removed}.</p>
        <p className="text-sm font-medium text-destructive">
          Nie zamykaj tej karty. Jeśli usuwanie się przerwie, dokończysz je
          tutaj.
        </p>
      </div>
    );
  }

  if (started || deleting) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="leading-relaxed">
          Usuwanie nie zostało dokończone. Goście nie widzą już tego wydarzenia,
          a część plików mogła zostać skasowana.
        </p>
        <FormError>{purge.error}</FormError>
        <Button
          variant="destructive"
          size="lg"
          disabled={!hydrated}
          onClick={finish}
        >
          <Trash2 aria-hidden />
          Dokończ usuwanie
        </Button>
      </div>
    );
  }

  const empty = files === 0 && wishes === 0;
  const confirmed = isExportConfirmed(exportCheck.state);
  const checking = exportCheck.state.status === "checking";
  const shown = JSON.stringify(exportCheck.state);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 leading-relaxed">
        <p className="font-medium">
          W wydarzeniu: {formatFileCount(files)} i {wishes}{" "}
          {pluralPl(wishes, ["wpis", "wpisy", "wpisów"])}.
        </p>
        <p>
          Usunięcie kasuje je wszystkie, a link i kody QR przestają działać.
          Tego nie da się cofnąć.
        </p>
      </div>

      <section
        aria-label="Kopia przed usunięciem"
        className="flex flex-col items-start gap-3 rounded-xl border bg-background p-4"
      >
        <ExportStatus
          state={exportCheck.state}
          empty={empty}
          onRetry={() => void exportCheck.check()}
        />
        <RecoverOutside
          recovery={recovery}
          outside={
            exportCheck.state.status === "ready" &&
            hasOutsideExport(exportCheck.state.outside)
          }
          onRecovered={() => void exportCheck.check()}
        />
        <Button asChild variant={confirmed ? "outline" : "default"}>
          <Link href={`/admin/events/${eventId}/export`}>
            <Download aria-hidden />
            Przejdź do eksportu
          </Link>
        </Button>
      </section>

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:max-w-sm">
          <Label htmlFor="delete-name" className="leading-snug break-words">
            Przepisz nazwę wydarzenia: {eventName}
          </Label>
          <Input
            id="delete-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? "delete-name-error" : undefined}
          />
          <FieldError
            id="delete-name-error"
            role="alert"
            errors={nameError ? [nameError] : undefined}
          />
        </div>
        {!confirmed && !checking && (
          <CheckboxField
            name="acknowledged"
            label="Rozumiem, że niepobranych plików nie da się odzyskać"
            checked={acknowledgedFor === shown}
            onChange={(checked) =>
              setAcknowledgedFor(checked ? shown : undefined)
            }
          />
        )}
        <FormError>{submission.error}</FormError>
        <Button
          type="submit"
          variant="destructive"
          size="lg"
          className="self-stretch sm:self-start"
          disabled={
            !hydrated || checking || submission.busy || recovery.running
          }
        >
          <Trash2 aria-hidden />
          Usuń wydarzenie na zawsze
        </Button>
      </form>
    </div>
  );
}
