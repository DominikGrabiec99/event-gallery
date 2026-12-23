"use client";

import { ImageUp, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { describeUploadLimits } from "@/lib/validation/limits";
import { summarizeUploads, useUploads } from "../upload-context";
import { FilePickerButton } from "./file-picker-button";
import { UploadList } from "./upload-list";
import { UploadSummaryCard } from "./upload-summary";

export function UploadScreen({ galleryPath }: { galleryPath: string }) {
  const { items, uploadOpen, limits } = useUploads();
  const summary = summarizeUploads(items);
  const allSent = summary.total > 0 && summary.done === summary.total;

  if (!uploadOpen) {
    return (
      <p className="leading-relaxed">
        Dodawanie plików jest zamknięte. Dziękujemy za wszystkie zdjęcia!
      </p>
    );
  }

  return (
    <>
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
        <FilePickerButton variant={items.length ? "outline" : "default"}>
          {items.length ? "Dodaj więcej" : "Wybierz zdjęcia i filmy"}
        </FilePickerButton>
        <p className="text-center text-xs text-muted-foreground">
          Limity: {describeUploadLimits(limits)}
        </p>
      </div>
    </>
  );
}
