"use client";

import { Download, RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InlineLoadError, LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNotice } from "@/components/ui/status-notice";
import { deletePath } from "@/features/admin/labels";
import { CheckboxField } from "@/features/events/components/checkbox-field";
import { currentDownloadMode } from "@/features/download/capabilities";
import { packLimits } from "@/features/download/packs";
import { formatBytes } from "@/lib/format/bytes";
import { formatTime } from "@/lib/format/date";
import { formatFileCount } from "@/lib/format/plural";
import { useClientValue } from "@/lib/hooks/use-client-value";
import type { DownloadLimits } from "@/lib/validation/limits";
import {
  describeOutsideExport,
  hasOutsideExport,
  hasUnconfirmedPack,
  wishesCoverage,
} from "../coverage";
import { lostFiles, planPacks } from "../packs";
import { MEMORY_PACK_BYTES, useExport } from "../use-export";
import { LostFiles } from "./lost-files";
import { PackCard } from "./pack-card";
import { WishesTextButton } from "./wishes-text-button";

export function ExportPanel({
  eventId,
  eventSlug,
  limits,
}: {
  eventId: string;
  eventSlug: string;
  limits: DownloadLimits;
}) {
  const {
    state,
    checking,
    includeUnpublished,
    setIncludeUnpublished,
    reload,
    start,
    cancel,
    retryLost,
    wishesDownloaded,
  } = useExport({ eventId, eventSlug });
  const mode = useClientValue(currentDownloadMode, null);
  const hasPicker = useClientValue(
    () => window.showSaveFilePicker !== undefined,
    true,
  );
  const busy = state.active !== null;
  const blocked = busy || checking || state.refreshing;
  const computer = mode === "zip";

  const { maxBytes } = packLimits("zip", limits);
  const packs = planPacks(
    state.files,
    state.saved,
    hasPicker ? maxBytes : Math.min(maxBytes, MEMORY_PACK_BYTES),
  );
  const next = packs.find((pack) => !pack.saved);
  const waiting = new Set(
    packs.filter((pack) => pack.missing).flatMap((pack) => pack.ids),
  );
  // Pobierana paczka zostaje na liście, nawet gdy nowy plan już jej nie ma.
  const { active } = state;
  const shown = active
    ? [
        ...packs.filter((pack) => pack.number !== active.pack.number),
        active.pack,
      ].sort((a, b) => a.number - b.number)
    : packs;
  const spis = wishesCoverage(state.wishes, state.saved.length > 0 && !next);
  const wishesMissing = spis === "missing";
  const wishesOutdated = state.status === "ready" && spis !== "current";
  const lost = lostFiles(state.files, state.saved);
  const complete =
    packs.length > 0 &&
    !next &&
    lost.length === 0 &&
    !wishesOutdated &&
    !packs.some((pack) => pack.saved?.wishesFailed);
  const unconfirmed = hasUnconfirmedPack(state.saved);
  const hasOutside = hasOutsideExport(state.outside);
  const totalBytes = state.files.reduce((sum, file) => sum + file.sizeBytes, 0);

  function content() {
    if (state.status === "error") {
      return (
        <LoadError
          title="Nie udało się wczytać plików"
          message={state.loadError}
          onRetry={reload}
        />
      );
    }
    if (state.status === "loading" || mode === null) {
      return (
        <div
          className="flex flex-col gap-3"
          role="status"
          aria-busy="true"
          aria-label="Ładowanie"
        >
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      );
    }
    return (
      <>
        {packs.length === 0 ? (
          <Empty className="flex-none border bg-background">
            <EmptyHeader>
              <EmptyTitle>Nie ma jeszcze plików</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <p className="font-medium">
            {formatFileCount(state.files.length)} · {formatBytes(totalBytes)}
          </p>
        )}
        {hasOutside && (
          <div className="flex flex-col items-start rounded-md bg-secondary px-4 py-3 text-sm">
            <p className="font-medium">
              Paczki nie obejmują niedokończonych rzeczy:{" "}
              {describeOutsideExport(state.outside)}.
            </p>
            {/* Przejście na inną stronę przerwałoby pobieranie paczki. */}
            {!busy && (
              <Link
                href={deletePath(eventId)}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
              >
                Zobacz, co można odzyskać (nic nie zostanie usunięte)
              </Link>
            )}
          </div>
        )}
        {state.skipped > 0 && (
          <p className="text-sm text-muted-foreground">
            Pominięto pliki, których już nie ma (usunięte albo ukryte):{" "}
            {state.skipped}.
          </p>
        )}
        {state.loadError && (
          <InlineLoadError message={state.loadError} onRetry={reload} />
        )}

        {state.notice && (
          <p className="text-sm font-medium text-destructive" role="alert">
            {state.notice}
          </p>
        )}
        {wishesOutdated && (
          <p className="text-sm font-medium text-destructive" role="alert">
            {wishesMissing
              ? "Spis wpisów nie został jeszcze pobrany."
              : "Spis wpisów jest nieaktualny."}{" "}
            Pobierz same wpisy (TXT) przyciskiem poniżej.
          </p>
        )}

        {lost.length > 0 && (
          <LostFiles
            eventId={eventId}
            files={lost}
            disabled={blocked}
            onRetry={retryLost}
          />
        )}

        {computer && shown.length > 0 && (
          <>
            {!hasPicker && (
              <p className="text-sm text-muted-foreground">
                W Chrome lub Edge paczki zapisują się prosto na dysk i mogą być
                większe.
              </p>
            )}
            <StatusNotice>
              {busy
                ? "Nie zamykaj karty i nie usypiaj komputera. Nie przechodź też na inne strony panelu."
                : complete &&
                  state.checkedAt !== null &&
                  `${
                    unconfirmed
                      ? "Wszystkie paczki przekazano do pobrania. Sprawdź, czy są w folderze pobranych."
                      : "Wszystkie paczki pobrane."
                  } Sprawdzono o ${formatTime(state.checkedAt)}.${
                    hasOutside ? " Niedokończonych rzeczy w nich nie ma." : ""
                  }`}
            </StatusNotice>
            {/* Po błędzie główną akcją jest „Spróbuj ponownie” przy paczce. */}
            {next && !busy && state.problem?.number !== next.number && (
              <Button
                size="lg"
                disabled={blocked}
                className="self-stretch sm:self-start"
                onClick={() => start(next)}
              >
                <Download aria-hidden />
                Pobierz paczkę {next.number}
              </Button>
            )}
            <ul aria-label="Paczki" className="flex flex-col gap-3">
              {shown.map((pack) => (
                <PackCard
                  key={pack.number}
                  pack={pack}
                  progressBytes={
                    active?.pack.number === pack.number ? active.bytes : null
                  }
                  problem={
                    state.problem?.number === pack.number
                      ? state.problem.message
                      : null
                  }
                  notAdded={
                    pack.saved?.failedIds.filter((id) => waiting.has(id))
                      .length ?? 0
                  }
                  disabled={blocked}
                  onDownload={() => start(pack)}
                  onSkip={
                    state.problem?.number === pack.number &&
                    state.problem.canSkip
                      ? () => start(pack, { skipFailed: true })
                      : undefined
                  }
                  onCancel={cancel}
                />
              ))}
            </ul>
          </>
        )}

        <Button
          variant="outline"
          className="self-stretch sm:self-start"
          disabled={busy || state.refreshing}
          onClick={reload}
        >
          <RefreshCw
            aria-hidden
            className={state.refreshing ? "animate-spin" : undefined}
          />
          {state.refreshing ? "Odświeżanie…" : "Odśwież listę"}
        </Button>
      </>
    );
  }

  return (
    <section aria-labelledby="export" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="export" className="text-lg font-semibold">
          Pobierz całe wydarzenie
        </h2>
        <p className="text-sm text-muted-foreground">
          Zdjęcia, filmy i załączniki z księgi w paczkach ZIP. Spis wpisów
          (wpisy.txt) jest w paczce nr 1.
        </p>
      </div>
      {mode !== null && !computer && (
        <p className="rounded-md bg-secondary px-4 py-3 text-sm font-medium">
          Otwórz tę stronę na komputerze, żeby pobrać paczki ze zdjęciami i
          filmami.
        </p>
      )}
      <CheckboxField
        name="unpublished"
        label="Dołącz ukryte i oczekujące"
        checked={includeUnpublished}
        onChange={setIncludeUnpublished}
        disabled={busy}
      />
      {content()}
      <WishesTextButton
        eventId={eventId}
        eventSlug={eventSlug}
        unpublished={includeUnpublished}
        highlight={wishesOutdated}
        onDownloaded={wishesDownloaded}
      />
    </section>
  );
}
