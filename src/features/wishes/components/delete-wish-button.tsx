"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** „Usuń” z potwierdzeniem — dla opublikowanego wpisu i dla szkicu. */
export function DeleteWishButton({
  onDelete,
  disabled,
}: {
  onDelete: () => Promise<void>;
  disabled?: boolean;
}) {
  return (
    <ConfirmDialog
      trigger={
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={disabled}
        >
          <Trash2 aria-hidden />
          Usuń
        </Button>
      }
      title="Usunąć wpis?"
      description="Wpis i jego załącznik znikną z księgi gości. Tego nie da się cofnąć."
      confirmLabel="Usuń wpis"
      onConfirm={onDelete}
    />
  );
}
