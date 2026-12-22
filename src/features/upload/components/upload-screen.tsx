"use client";

import { ImageUp } from "lucide-react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useUploads } from "../upload-context";
import { FilePickerButton } from "./file-picker-button";
import { UploadList } from "./upload-list";
import { UploadSummaryCard } from "./upload-summary";

export function UploadScreen() {
  const { items, uploadOpen } = useUploads();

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
      <div className="sticky bottom-0 mt-auto bg-background pt-3 pb-1">
        <FilePickerButton variant={items.length ? "outline" : "default"}>
          {items.length ? "Dodaj więcej" : "Wybierz zdjęcia i filmy"}
        </FilePickerButton>
      </div>
    </>
  );
}
