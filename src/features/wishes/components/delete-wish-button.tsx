"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { useAsyncAction } from "@/lib/hooks/use-async-action";

/** „Usuń” z potwierdzeniem — dla opublikowanego wpisu i dla szkicu. */
export function DeleteWishButton({
  onDelete,
  disabled,
}: {
  onDelete: () => Promise<void>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAsyncAction();

  async function confirm() {
    if (await run(onDelete)) setOpen(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={disabled}
        >
          <Trash2 aria-hidden />
          Usuń
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Usunąć wpis?</AlertDialogTitle>
          <AlertDialogDescription>
            Wpis i jego załącznik znikną z księgi gości. Tego nie da się cofnąć.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormError>{error}</FormError>
        <AlertDialogFooter>
          <AlertDialogCancel>Anuluj</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? "Usuwanie…" : "Usuń wpis"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
