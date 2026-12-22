"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils/cn";
import { summarizeUploads, useUploads } from "../upload-context";
import { FilePickerButton } from "./file-picker-button";

/**
 * Wejście do wysyłania (start, galeria): stan trwającej wysyłki + wybór plików,
 * który od razu przenosi na ekran wysyłania.
 */
export function UploadEntry({
  uploadPath,
  className,
  children,
}: {
  uploadPath: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const { items } = useUploads();
  const summary = summarizeUploads(items);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {summary.total > 0 && (
        <Link
          href={uploadPath}
          className="flex min-h-11 items-center justify-between gap-3 rounded-md bg-secondary px-4 py-3 text-sm text-foreground"
        >
          <span>
            {summary.pending > 0
              ? `Wysyłanie: ${summary.done} z ${summary.total}`
              : `Wysłane pliki: ${summary.done} z ${summary.total}`}
          </span>
          <ChevronRight aria-hidden className="size-4" />
        </Link>
      )}
      <FilePickerButton onPicked={() => router.push(uploadPath)}>
        Dodaj zdjęcia i filmy
      </FilePickerButton>
      {children}
    </div>
  );
}
