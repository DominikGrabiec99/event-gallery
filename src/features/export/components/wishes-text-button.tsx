"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { StatusNotice } from "@/components/ui/status-notice";
import { AdminSessionError } from "@/lib/api/admin-session";
import { saveBlob } from "@/lib/browser/trigger-download";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import { fetchWishesText } from "../api-client";

const FAILED =
  "Nie udało się pobrać wpisów. Sprawdź połączenie i spróbuj ponownie.";

/** Same wpisy z księgi: działa bez plików i na telefonie. */
export function WishesTextButton({
  eventId,
  eventSlug,
  unpublished,
  highlight,
  onDownloaded,
}: {
  eventId: string;
  eventSlug: string;
  unpublished: boolean;
  /** Spis jest nieaktualny — przycisk jako główny. */
  highlight: boolean;
  onDownloaded: (stamps: string[]) => void;
}) {
  const { busy, error, run } = useAsyncAction();
  const [done, setDone] = useState(false);

  async function download() {
    setDone(false);
    const ok = await run(async () => {
      const { blob, stamps } = await fetchWishesText(
        eventId,
        unpublished,
        new AbortController().signal,
      ).catch((error) => {
        if (error instanceof AdminSessionError) throw error;
        throw new Error(FAILED);
      });
      saveBlob(blob, `${eventSlug}_wpisy.txt`);
      onDownloaded(stamps);
    });
    setDone(ok);
  }

  return (
    <div className="flex flex-col gap-2 sm:items-start">
      <Button
        variant={highlight ? "default" : "outline"}
        disabled={busy}
        onClick={download}
      >
        <FileText aria-hidden />
        {busy
          ? "Pobieranie wpisów…"
          : error
            ? "Spróbuj pobrać wpisy ponownie"
            : "Pobierz same wpisy (TXT)"}
      </Button>
      <FormError>{error}</FormError>
      <StatusNotice>
        {done && "Przekazano plik z wpisami do pobrania."}
      </StatusNotice>
    </div>
  );
}
