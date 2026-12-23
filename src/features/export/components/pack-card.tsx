import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormError } from "@/components/ui/field-error";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/lib/format/bytes";
import { formatDateTime } from "@/lib/format/date";
import { formatFileCount } from "@/lib/format/plural";
import type { ExportPack } from "../packs";

const WISHES_FAILED =
  "Nie udało się dodać pliku wpisy.txt do tej paczki. Pobierz ją ponownie albo pobierz same wpisy (TXT).";

export function PackCard({
  pack,
  progressBytes,
  problem,
  notAdded,
  disabled,
  onDownload,
  onSkip,
  onCancel,
}: {
  pack: ExportPack;
  /** Liczba = paczka właśnie się pobiera. */
  progressBytes: number | null;
  problem: string | null;
  /** Ile plików tej paczki czeka w paczkach brakujących. */
  notAdded: number;
  /** Trwa pobieranie którejś paczki. */
  disabled: boolean;
  onDownload: () => void;
  /** Jest po nieudanej próbie: zapisz resztę paczki bez przerywania. */
  onSkip?: () => void;
  onCancel: () => void;
}) {
  const { saved, number } = pack;
  const active = progressBytes !== null;
  const title = `Paczka ${number}${pack.missing ? " (brakujące)" : ""}`;
  const retry = problem !== null || saved?.wishesFailed;
  /** Próba, w której nie udało się dodać żadnego pliku (bez archiwum). */
  const empty = saved !== null && saved.ids.length === 0;

  return (
    <Card role="listitem" aria-label={title} className="gap-0 py-4">
      <CardContent className="flex flex-col gap-2 px-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">
            {formatFileCount(pack.ids.length)} · {formatBytes(pack.bytes)}
          </p>
        </div>

        {active ? (
          <>
            <p className="text-sm">
              Pobieranie: {formatBytes(progressBytes)} z{" "}
              {formatBytes(pack.bytes)}
            </p>
            <Progress
              value={Math.min(
                100,
                (progressBytes / Math.max(1, pack.bytes)) * 100,
              )}
              aria-label={`Postęp: ${title}`}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {!saved
              ? "Nie pobrana"
              : empty
                ? "Nic nie zapisano: żadnego pliku nie udało się dodać."
                : `${saved.confirmed ? "Pobrana" : "Przekazano do pobrania"} ${formatDateTime(saved.savedAt)}`}
          </p>
        )}

        {!active && notAdded > 0 && (
          <p className="text-sm font-medium text-destructive">
            Nie udało się dodać: {formatFileCount(notAdded)}. Trafią do paczki
            brakujących.
          </p>
        )}
        {!active && (
          <FormError>
            {problem ?? (saved?.wishesFailed ? WISHES_FAILED : null)}
          </FormError>
        )}

        {active ? (
          <Button variant="outline" className="self-start" onClick={onCancel}>
            Anuluj
          </Button>
        ) : (
          ((saved && !empty) || retry) && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant={retry ? "default" : "outline"}
                disabled={disabled}
                onClick={onDownload}
              >
                {retry ? "Spróbuj ponownie" : "Pobierz ponownie"}
              </Button>
              {onSkip && (
                <Button
                  variant="outline"
                  className="h-auto min-h-11 whitespace-normal"
                  disabled={disabled}
                  onClick={onSkip}
                >
                  Pomiń nieudane i pobierz resztę
                </Button>
              )}
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}
