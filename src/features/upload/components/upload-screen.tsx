"use client";

import { ImageUp, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { describeUploadLimits } from "@/lib/validation/limits";
import { isUnsent } from "../queue";
import { summarizeUploads, useUploads } from "../upload-context";
import { FilePickerButton } from "./file-picker-button";
import { UploadList } from "./upload-list";
import { UploadSummaryCard } from "./upload-summary";

const CLOSED_MESSAGE =
  "Dodawanie plików jest zamknięte. Dziękujemy za wszystkie zdjęcia!";

/** Rezygnacja z niewysłanych plików; załączniki wpisów usuwa się w księdze. */
function RemoveWaitingButton() {
  const { items, remove } = useUploads();
  // Także zachowane po odmowie przez limit.
  const waiting = items.filter(
    (item) => (isUnsent(item) || item.limit) && !item.payload.wish,
  );
  if (waiting.length === 0) return null;
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="self-center text-destructive">
          Usuń oczekujące pliki
        </Button>
      }
      title="Usunąć oczekujące pliki?"
      description={
        // Zarejestrowany plik mógł już dotrzeć: usuwamy go także z serwera.
        waiting.some((item) => item.payload.mediaId)
          ? "Pliki znikną z tej listy, a te, które już dotarły, także z galerii. W telefonie zdjęcia zostają."
          : "Niewysłane pliki znikną z tej listy i nie trafią do galerii. W telefonie zdjęcia zostają."
      }
      confirmLabel="Usuń pliki"
      // Od końca, żeby zwolnione miejsce nie startowało pliku do usunięcia.
      onConfirm={async () =>
        waiting.toReversed().forEach((item) => remove(item.id))
      }
    />
  );
}

export function UploadScreen({ galleryPath }: { galleryPath: string }) {
  const { items, uploadOpen, limits, refreshLimits } = useUploads();
  const refusedByLimit = items.some((item) => item.limit);
  // Organizator mógł podnieść limit: wtedy przy pliku pojawia się „Ponów”.
  useEffect(() => {
    if (refusedByLimit) void refreshLimits();
  }, [refusedByLimit, refreshLimits]);
  const summary = summarizeUploads(items);
  const allSent = summary.total > 0 && summary.done === summary.total;

  // Po zamknięciu pokazujemy jeszcze pliki, które zostały w kolejce.
  if (!uploadOpen && items.length === 0) {
    return <p className="leading-relaxed">{CLOSED_MESSAGE}</p>;
  }

  return (
    <>
      {!uploadOpen && <p className="leading-relaxed">{CLOSED_MESSAGE}</p>}
      {items.length === 0 ? (
        <Empty className="flex-none border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ImageUp aria-hidden />
            </EmptyMedia>
            <EmptyTitle>Nie wybrano jeszcze plików</EmptyTitle>
            <EmptyDescription>
              Wybierz zdjęcia i filmy z telefonu. Możesz zaznaczyć wiele naraz.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <UploadSummaryCard />
          <UploadList />
          <RemoveWaitingButton />
        </>
      )}
      <div className="sticky bottom-0 mt-auto flex flex-col gap-3 bg-background pt-3 pb-1">
        {allSent && (
          <Button asChild size="lg">
            <Link href={galleryPath}>
              <LayoutGrid aria-hidden />
              Zobacz galerię
            </Link>
          </Button>
        )}
        {uploadOpen && (
          <>
            <FilePickerButton variant={items.length ? "outline" : "default"}>
              {items.length ? "Dodaj więcej" : "Wybierz zdjęcia i filmy"}
            </FilePickerButton>
            <p className="text-center text-xs text-muted-foreground">
              Limity: {describeUploadLimits(limits)}
            </p>
          </>
        )}
      </div>
    </>
  );
}
