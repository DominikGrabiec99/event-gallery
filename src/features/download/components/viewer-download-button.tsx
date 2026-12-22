"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { currentDownloadMode, type DownloadMode } from "../capabilities";
import { DownloadDialog } from "./download-dialog";

/** „Pobierz” w podglądzie jednego pliku. */
export function ViewerDownloadButton({
  token,
  eventSlug,
  mediaId,
}: {
  token: string;
  eventSlug: string;
  mediaId: string;
}) {
  // Zapamiętany plik — nie zmienia się, nawet gdy podgląd pójdzie dalej.
  const [target, setTarget] = useState<{
    id: string;
    mode: DownloadMode;
  } | null>(null);

  return (
    <>
      <Button
        variant="inverse"
        onClick={() => setTarget({ id: mediaId, mode: currentDownloadMode() })}
      >
        <Download aria-hidden />
        Pobierz
      </Button>
      {target && (
        <DownloadDialog
          token={token}
          eventSlug={eventSlug}
          mediaIds={[target.id]}
          preferredMode={target.mode}
          onClose={() => setTarget(null)}
        />
      )}
    </>
  );
}
