"use client";

import { Clock, Film, Pencil, Play } from "lucide-react";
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
import { formatDuration, formatTime } from "@/lib/format/date";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import type { GalleryItem } from "@/lib/validation/gallery";
import { updateWishSchema, type WishItem } from "@/lib/validation/wishes";
import { DeleteWishButton } from "./delete-wish-button";

/** Miniatura załącznika; kliknięcie otwiera pełny podgląd. */
function AttachmentThumb({
  attachment,
  onOpen,
}: {
  attachment: GalleryItem;
  onOpen: () => void;
}) {
  const label =
    attachment.kind === "video" ? "Odtwórz film z życzeniami" : "Pokaż zdjęcie";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none"
    >
      {attachment.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatura z presigned URL storage
        <img
          src={attachment.thumbUrl}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <Film aria-hidden className="m-auto size-6 text-muted-foreground" />
      )}
      {attachment.kind === "video" && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-13 items-center justify-center rounded-full bg-black/50 text-white">
            <Play aria-hidden className="size-5 fill-current" />
          </span>
          {attachment.durationS !== null && (
            <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
              {formatDuration(attachment.durationS)}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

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

  async function save() {
    const parsed = updateWishSchema.shape.body.safeParse(body);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    if (await run(() => onSave(parsed.data))) setOpen(false);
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

export function WishCard({
  wish,
  now,
  onOpenAttachment,
  onEdit,
  onDelete,
}: {
  wish: WishItem;
  now: number;
  onOpenAttachment: (attachment: GalleryItem) => void;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const canChange = wish.editableUntil !== null && now < wish.editableUntil;
  const minutesLeft = canChange
    ? Math.ceil((wish.editableUntil! - now) / 60_000)
    : 0;

  return (
    <article className="flex flex-col gap-3 rounded-lg bg-muted p-4">
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold break-words">
          {wish.guestName}
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatTime(wish.publishedAt)}
          {wish.edited && " · edytowano"}
        </span>
      </header>
      <p className="text-[15px] leading-relaxed break-words whitespace-pre-line text-foreground/90">
        {wish.body}
      </p>
      {wish.attachment && (
        <AttachmentThumb
          attachment={wish.attachment}
          onOpen={() => onOpenAttachment(wish.attachment!)}
        />
      )}
      {wish.status === "pending" && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock aria-hidden className="size-3.5" />
          Czeka na akceptację organizatora
        </p>
      )}
      {canChange && (
        <div className="flex flex-wrap items-center gap-2">
          <EditWishDialog wish={wish} onSave={onEdit} />
          <DeleteWishButton onDelete={onDelete} />
          <span className="text-xs text-muted-foreground">
            Twój wpis · zmiany jeszcze przez {minutesLeft} min
          </span>
        </div>
      )}
    </article>
  );
}
