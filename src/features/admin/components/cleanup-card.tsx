"use client";

import { BrushCleaning } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { StatusNotice } from "@/components/ui/status-notice";
import { useCleanup } from "../use-cleanup";

/** Niedokończone wysyłki i wpisy; bez nich karty nie widać. */
export function CleanupCard({
  eventId,
  files,
  wishes,
}: {
  eventId: string;
  files: number;
  wishes: number;
}) {
  const router = useRouter();
  const cleanup = useCleanup(eventId, false);
  const { totals, finished } = cleanup;

  async function start() {
    if (await cleanup.start()) router.refresh();
  }

  const leftovers = files + wishes > 0;
  if (!leftovers && !finished) return null;

  return (
    <section
      aria-label="Sprzątanie"
      className="flex flex-col items-start gap-3 rounded-xl border bg-background p-4"
    >
      <StatusNotice>
        {finished &&
          `Posprzątano. Usunięte wysyłki: ${totals.removed}. Do akceptacji trafiły wpisy: ${totals.wishesToApproval}, pliki: ${totals.filesToApproval}. Opublikowane wpisy: ${totals.published}.`}
      </StatusNotice>
      {leftovers && !finished && (
        <>
          <p className="text-sm font-medium">
            Do posprzątania. Niedokończone wysyłki: {files}, zawieszone wpisy:{" "}
            {wishes}.
          </p>
          <p className="text-sm text-muted-foreground">
            Usuniemy wysyłki starsze niż 45 dni, które nie dotarły w całości.
            Kompletne pliki i stare wpisy trafią do akceptacji.
          </p>
          {cleanup.running && (
            <p role="status" className="text-sm">
              Sprzątanie… Usunięte wysyłki: {totals.removed}.
            </p>
          )}
          <FormError>{cleanup.error}</FormError>
          <Button variant="outline" disabled={cleanup.running} onClick={start}>
            <BrushCleaning aria-hidden />
            {cleanup.running
              ? "Sprzątanie…"
              : cleanup.error
                ? "Spróbuj ponownie"
                : "Posprzątaj"}
          </Button>
        </>
      )}
    </section>
  );
}
