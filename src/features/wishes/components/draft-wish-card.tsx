"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { Progress } from "@/components/ui/progress";
import { fitsLimitsNow } from "@/features/upload/messages";
import type { UploadItem } from "@/features/upload/queue";
import type { UploadPayload } from "@/features/upload/transport";
import { useUploads } from "@/features/upload/upload-context";
import { getGuestId } from "@/lib/guest/identity";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import { deleteWish, publishWishWithoutAttachment } from "../api-client";
import { DeleteWishButton } from "./delete-wish-button";

/**
 * Własny wpis, którego załącznik jeszcze się wysyła (albo się nie udał).
 * Po dotarciu pliku serwer publikuje wpis i pojawia się on na zwykłej liście.
 */
export function DraftWishCard({
  token,
  upload,
  onResolved,
}: {
  token: string;
  upload: UploadItem<UploadPayload>;
  onResolved: () => void;
}) {
  const { retry, remove, unlock, limits } = useUploads();
  const { busy, error, run } = useAsyncAction();
  const draft = upload.payload.wish!;
  const wishId = draft.id;
  const problem = upload.status === "failed" || upload.status === "rejected";

  /** Akcja kończąca szkic: po sukcesie znika z kolejki i odświeżamy listę. */
  async function resolve(action: () => Promise<void>) {
    await action();
    remove(upload.id);
    onResolved();
  }

  const deleteButton = (
    <DeleteWishButton
      disabled={busy}
      onDelete={() => resolve(() => deleteWish(token, wishId, getGuestId()))}
    />
  );
  const held = upload.status === "locked" || upload.status === "closed";

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-dashed bg-background p-4">
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold">{draft.guestName}</h2>
        <span className="text-xs text-muted-foreground">Twój wpis</span>
      </header>
      <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">
        {draft.body}
      </p>

      {problem ? (
        <>
          <p className="text-sm text-destructive">
            {upload.message ?? "Nie udało się wysłać załącznika."}
          </p>
          <div className="flex flex-wrap gap-2">
            {(upload.status === "failed" || fitsLimitsNow(upload, limits)) && (
              <Button
                variant="outline"
                onClick={() => retry(upload.id)}
                disabled={busy}
              >
                <RotateCw aria-hidden />
                Ponów
              </Button>
            )}
            <Button
              disabled={busy}
              onClick={() =>
                run(() =>
                  resolve(() =>
                    publishWishWithoutAttachment(token, wishId, getGuestId()),
                  ),
                )
              }
            >
              Opublikuj bez załącznika
            </Button>
            {deleteButton}
          </div>
          <FormError>{error}</FormError>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {(upload.status === "offline" && "Załącznik czeka na internet…") ||
              (upload.status === "locked" && "Załącznik czeka na hasło…") ||
              (upload.status === "closed" &&
                "Załącznik czeka — dodawanie zamknięte.") ||
              (upload.status === "gone" &&
                "Załącznik czeka — link nie działa.") ||
              "Wysyłanie załącznika — wpis pojawi się po jego dotarciu."}
          </p>

          {upload.status === "uploading" && (
            <Progress
              value={Math.round(upload.progress * 100)}
              aria-label="Wysyłanie załącznika"
              className="h-1.5"
            />
          )}
          <div className="flex flex-wrap gap-2">
            {/* Wyjście, gdy hasło podano w innej karcie albo znów otwarto. */}
            {held && (
              <Button variant="outline" onClick={unlock}>
                <RotateCw aria-hidden />
                Ponów
              </Button>
            )}
            {deleteButton}
          </div>
          <FormError>{error}</FormError>
        </div>
      )}
    </article>
  );
}
