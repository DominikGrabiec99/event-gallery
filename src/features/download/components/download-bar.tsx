"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format/bytes";
import type { GalleryItem } from "@/lib/validation/gallery";
import { currentDownloadMode, type DownloadMode } from "../capabilities";
import { DownloadDialog } from "./download-dialog";

const BUTTON_LABELS: Record<DownloadMode, string> = {
  share: "Zapisz w telefonie",
  anchor: "Pobierz pliki",
  zip: "Pobierz ZIP",
};

/** Pasek trybu zaznaczania: licznik, rozmiar i główny przycisk pobierania. */
export function DownloadBar({
  token,
  eventSlug,
  selected,
  onDone,
}: {
  token: string;
  eventSlug: string;
  selected: GalleryItem[];
  onDone(): void;
}) {
  // Pasek pojawia się dopiero po kliknięciu, więc zawsze w przeglądarce.
  const [mode] = useState(currentDownloadMode);
  const [mediaIds, setMediaIds] = useState<string[] | null>(null);
  const bytes = selected.reduce((sum, item) => sum + item.sizeBytes, 0);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-sm font-medium" aria-live="polite">
        Zaznaczono {selected.length}
        {selected.length > 0 && ` · ${formatBytes(bytes)}`}
      </p>
      <Button
        size="lg"
        disabled={selected.length === 0}
        onClick={() => setMediaIds(selected.map((item) => item.id))}
      >
        <Download aria-hidden />
        {/* Jeden plik na komputerze pobieramy bez pakowania. */}
        {mode === "zip" && selected.length === 1
          ? "Pobierz plik"
          : BUTTON_LABELS[mode]}
      </Button>
      {mediaIds && (
        <DownloadDialog
          token={token}
          eventSlug={eventSlug}
          mediaIds={mediaIds}
          preferredMode={mode}
          onClose={(completed) => {
            setMediaIds(null);
            if (completed) onDone();
          }}
        />
      )}
    </div>
  );
}
