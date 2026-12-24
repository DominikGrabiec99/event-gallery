"use client";

import { LifeBuoy } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { StatusNotice } from "@/components/ui/status-notice";
import type { useCleanup } from "@/features/admin/use-cleanup";

/** Ratunek przed usunięciem: to, co dotarło w całości, trafia do eksportu. */
export function RecoverOutside({
  recovery,
  outside,
  onRecovered,
}: {
  /** Stan trzyma rodzic: w trakcie odzyskiwania blokuje usuwanie. */
  recovery: ReturnType<typeof useCleanup>;
  /** Jest coś spoza eksportu. */
  outside: boolean;
  onRecovered: () => void;
}) {
  const router = useRouter();
  const { totals, finished } = recovery;

  async function start() {
    if (!(await recovery.start())) return;
    router.refresh();
    onRecovered();
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <StatusNotice>
        {finished &&
          `Do akceptacji trafiły pliki: ${totals.filesToApproval}, wpisy: ${totals.wishesToApproval}. Opublikowane wpisy: ${totals.published}.`}
      </StatusNotice>
      {outside && (
        <>
          <p className="text-sm text-muted-foreground">
            {finished
              ? "Tego, co zostało, nie da się teraz odzyskać: to wysyłki, które nie dotarły w całości, pliki zastąpione przez gościa i wpisy z ostatniej godziny, które gość może jeszcze kończyć."
              : "Pliki, które dotarły w całości, i porzucone wpisy możesz przenieść do akceptacji, a potem pobrać w eksporcie. Wpisy z dosłanym załącznikiem opublikują się jak zwykle. Niczego nie usuniemy."}
          </p>
          <FormError>{recovery.error}</FormError>
          <Button
            type="button"
            variant="outline"
            disabled={recovery.running}
            onClick={start}
          >
            <LifeBuoy aria-hidden />
            {recovery.running
              ? "Odzyskujemy…"
              : recovery.error
                ? "Spróbuj ponownie"
                : "Odzyskaj do akceptacji"}
          </Button>
        </>
      )}
    </div>
  );
}
