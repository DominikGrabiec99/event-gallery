"use client";

import { RefreshCw } from "lucide-react";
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
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/components/action-form";
import { rotateTokenAction } from "../actions";

export function RotateTokenDialog({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" className="text-destructive">
          <RefreshCw aria-hidden />
          Wygeneruj nowy link
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Wygenerować nowy link?</AlertDialogTitle>
          <AlertDialogDescription>
            Obecny link i wszystkie wydrukowane kody QR, także te w wydrukowanej
            księdze gości, przestaną działać. Goście będą potrzebowali nowego
            linku albo nowych kodów.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* Zamykamy dopiero po sukcesie, żeby było widać „w trakcie” i błąd. */}
        <ActionForm action={rotateTokenAction} onDone={() => setOpen(false)}>
          <input type="hidden" name="id" value={eventId} />
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <SubmitButton variant="destructive" pendingLabel="Generowanie…">
              Tak, nowy link
            </SubmitButton>
          </AlertDialogFooter>
        </ActionForm>
      </AlertDialogContent>
    </AlertDialog>
  );
}
