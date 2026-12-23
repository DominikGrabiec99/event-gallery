"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUploads } from "@/features/upload/upload-context";
import { ApiClientError } from "@/lib/api/client";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import {
  checkWishBody,
  updateWishSchema,
  type WishItem,
} from "@/lib/validation/wishes";
import { DeleteWishButton } from "./delete-wish-button";

function EditWishDialog({
  wish,
  onSave,
}: {
  wish: WishItem;
  onSave: (body: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(wish.body);
  const { busy, error, setError, run } = useAsyncAction();

  const { checkLimits, refreshLimits } = useUploads();

  async function save() {
    const saved = await run(async () => {
      // Jak na serwerze: starszy, dłuższy wpis można poprawiać bez wydłużania.
      const tooLong = await checkLimits((limits) =>
        checkWishBody(body, Math.max(limits.wishMaxChars, wish.body.length)),
      );
      if (tooLong) throw new Error(tooLong);
      const parsed = updateWishSchema.shape.body.safeParse(body);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      try {
        await onSave(parsed.data);
      } catch (error) {
        if (error instanceof ApiClientError && error.code === "WISH_TOO_LONG") {
          void refreshLimits();
        }
        throw error;
      }
    });
    if (saved) setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setBody(wish.body);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Pencil aria-hidden />
          Edytuj
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Popraw wpis</DialogTitle>
        </DialogHeader>
        <Label htmlFor={`edit-${wish.id}`} className="sr-only">
          Treść wpisu
        </Label>
        <Textarea
          id={`edit-${wish.id}`}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={6}
          className="text-base"
        />
        <FormError>{error}</FormError>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" size="lg">
              Anuluj
            </Button>
          </DialogClose>
          <Button size="lg" onClick={save} disabled={busy}>
            {busy ? "Zapisywanie…" : "Zapisz"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Edycja i usuwanie własnego wpisu — przez 15 minut od dodania. */
export function WishOwnerActions({
  wish,
  now,
  onEdit,
  onDelete,
}: {
  wish: WishItem;
  now: number;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  if (wish.editableUntil === null || now >= wish.editableUntil) return null;
  const minutesLeft = Math.ceil((wish.editableUntil - now) / 60_000);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <EditWishDialog wish={wish} onSave={onEdit} />
      <DeleteWishButton onDelete={onDelete} />
      <span className="text-xs text-muted-foreground">
        Twój wpis · zmiany jeszcze przez {minutesLeft} min
      </span>
    </div>
  );
}
