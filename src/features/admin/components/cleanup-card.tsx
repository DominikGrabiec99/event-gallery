"use client";

import { BrushCleaning } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { StatusNotice } from "@/components/ui/status-notice";
import { useSteppedAction } from "@/lib/hooks/use-stepped-action";
import { cleanupEventStepAction } from "../actions";
import { callAction } from "../call-action";

const NOTHING = {
  removed: 0,
  published: 0,
  wishesToApproval: 0,
  filesToApproval: 0,
};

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
  const [totals, setTotals] = useState(NOTHING);
  const [finished, setFinished] = useState(false);
  const cleanup = useSteppedAction(async () => {
    const step = await callAction(() => cleanupEventStepAction(eventId));
    setTotals((sum) => ({
      removed: sum.removed + step.removed,
      published: sum.published + step.published,
      wishesToApproval: sum.wishesToApproval + step.wishesToApproval,
      filesToApproval: sum.filesToApproval + step.filesToApproval,
    }));
    return step;
  });

  async function start() {
    setFinished(false);
    setTotals(NOTHING);
    if (!(await cleanup.run())) return;
    setFinished(true);
    router.refresh();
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
