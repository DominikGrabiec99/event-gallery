"use client";

import { Film, ImagePlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { GuestNameField } from "@/components/guest/guest-name-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUploads } from "@/features/upload/upload-context";
import { ApiClientError, errorMessage } from "@/lib/api/client";
import { getGuestId, getGuestName } from "@/lib/guest/identity";
import { cn } from "@/lib/utils/cn";
import { checkMediaFile, mediaKind, resolveMime } from "@/lib/validation/media";
import {
  createWishSchema,
  WISH_BODY_MAX_LENGTH,
} from "@/lib/validation/wishes";
import { createWish } from "../api-client";
import {
  clearUnsentWish,
  getUnsentWish,
  keepUnsentWish,
  rememberDraft,
} from "../drafts";

type FieldErrors = Partial<
  Record<"guestName" | "body" | "attachment", string[]>
>;

function AttachmentPreview({
  file,
  onRemove,
}: {
  file: File;
  onRemove: () => void;
}) {
  const mime = resolveMime(file);
  const isPhoto = mime !== null && mediaKind(mime) === "photo";
  const previewUrl = useMemo(
    () => (isPhoto ? URL.createObjectURL(file) : null),
    [file, isPhoto],
  );
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  return (
    <div className="flex items-center gap-3 rounded-md border p-2.5">
      <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-secondary text-muted-foreground">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- lokalny podgląd wybranego pliku
          <img src={previewUrl} alt="" className="size-full object-cover" />
        ) : (
          <Film aria-hidden className="size-5" />
        )}
      </div>
      <p className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Usuń załącznik"
        onClick={onRemove}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

/** Nowy wpis: podpis, życzenia i opcjonalnie jedno zdjęcie albo film. */
export function WishForm({
  token,
  listPath,
  maxVideoSeconds,
}: {
  token: string;
  listPath: string;
  maxVideoSeconds: number;
}) {
  const router = useRouter();
  const { addFiles } = useUploads();
  const fileInputId = useId();
  const [body, setBody] = useState(() => getUnsentWish(token).body);
  const [file, setFile] = useState<File | null>(
    () => getUnsentWish(token).file,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Zapis na bieżąco: ekran hasła może zastąpić formularz w każdej chwili.
  useEffect(() => {
    keepUnsentWish(token, { body, file });
  }, [token, body, file]);

  function pickFile(picked: File | undefined) {
    if (!picked) return;
    const problem = checkMediaFile(
      { mime: resolveMime(picked), sizeBytes: picked.size },
      { maxVideoSeconds },
    );
    setErrors((previous) => ({
      ...previous,
      attachment: problem ? [problem.message] : undefined,
    }));
    setFile(problem ? null : picked);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = createWishSchema.safeParse({
      guestId: getGuestId(),
      guestName: getGuestName(),
      body,
      withAttachment: file !== null,
    });
    if (!parsed.success) {
      const fieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof FieldErrors;
        fieldErrors[field] = [...(fieldErrors[field] ?? []), issue.message];
      }
      setErrors(fieldErrors);
      return;
    }

    setPending(true);
    setFormError(null);
    try {
      const { wishId } = await createWish(token, parsed.data);
      if (file) {
        // Załącznik idzie wspólną kolejką wysyłek; wpis opublikuje się po jego dotarciu.
        rememberDraft(wishId, {
          guestName: parsed.data.guestName,
          body: parsed.data.body,
        });
        addFiles([file], { wishId });
      }
      clearUnsentWish(token);
      router.push(listPath);
    } catch (error) {
      // Włączono hasło: pokazujemy ekran hasła (wpis jest już zapamiętany).
      if (error instanceof ApiClientError && error.status === 401) {
        router.refresh();
      }
      setFormError(errorMessage(error, "Nie udało się dodać wpisu."));
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-5">
      <GuestNameField label="Podpis" required errors={errors.guestName} />

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="wish-body">Życzenia</Label>
          <span
            className={cn(
              "text-xs",
              body.length > WISH_BODY_MAX_LENGTH
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {body.length} / {WISH_BODY_MAX_LENGTH}
          </span>
        </div>
        <Textarea
          id="wish-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Napisz kilka słów…"
          rows={6}
          className="min-h-40 text-base"
          aria-invalid={Boolean(errors.body)}
          aria-describedby={errors.body ? "wish-body-error" : undefined}
        />
        <FieldError id="wish-body-error" errors={errors.body} />
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">
          Zdjęcie lub film{" "}
          <span className="font-normal text-muted-foreground">
            (opcjonalnie, film do {maxVideoSeconds} s)
          </span>
        </p>
        {file ? (
          <AttachmentPreview file={file} onRemove={() => setFile(null)} />
        ) : (
          <>
            <input
              id={fileInputId}
              type="file"
              accept="image/*,video/*"
              className="peer sr-only"
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <label
              htmlFor={fileInputId}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "cursor-pointer border-dashed peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
              )}
            >
              <ImagePlus aria-hidden />
              Dodaj zdjęcie lub film
            </label>
          </>
        )}
        <FieldError role="alert" errors={errors.attachment} />
      </div>

      <div className="mt-auto flex flex-col gap-2 pt-2">
        <FormError>{formError}</FormError>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Zapisywanie…" : "Dodaj wpis"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Możesz poprawić lub usunąć wpis przez 15 minut
        </p>
      </div>
    </form>
  );
}
