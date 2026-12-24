"use client";

import { Film, ImagePlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { GuestNameField } from "@/components/guest/guest-name-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUploads } from "@/features/upload/upload-context";
import { ApiClientError, errorMessage } from "@/lib/api/client";
import { withTimeout } from "@/lib/async/timeout";
import { getGuestId, getGuestName } from "@/lib/guest/identity";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { useEarlyInput } from "@/lib/hooks/use-early-input";
import { cn } from "@/lib/utils/cn";
import { randomUuid } from "@/lib/utils/uuid";
import { describeUploadLimits } from "@/lib/validation/limits";
import { checkMediaFile, mediaKind, resolveMime } from "@/lib/validation/media";
import { checkWishBody, createWishSchema } from "@/lib/validation/wishes";
import { createWish } from "../api-client";
import { clearWishDraft, readWishDraft, saveWishDraft } from "../drafts";

/** Tyle najwyżej czekamy na zapisany załącznik, zanim pozwolimy wysłać. */
const RESTORE_MS = 2_000;
const DESCRIBE_MS = 1_000;

type Attachment = { uploadId: string; file: File };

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
}: {
  token: string;
  listPath: string;
}) {
  const router = useRouter();
  const {
    eventId,
    addFiles,
    limits,
    refreshLimits,
    checkLimits,
    holdAttachment,
    heldAttachment,
    remove,
  } = useUploads();
  const maxChars = limits.wishMaxChars;
  const fileInputId = useId();
  const [body, setBody] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [restoring, setRestoring] = useState(false);
  // Plik wybrany teraz wygrywa z zapisanym.
  const picked = useRef(false);
  // Zapisany formularz to wpis, który już poszedł; pierwsza zmiana zaczyna nowy.
  const alreadySent = useRef(false);
  // Tekst wpisany, zanim było wiadomo, czy zapisany formularz już poszedł.
  const typed = useRef<string | null>(null);
  // Rozstrzygnięcie losu zapisanego załącznika; do tego czasu go nie ruszamy.
  const restored = useRef<Promise<void>>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [checking, setChecking] = useState(false);
  const bodyLength = body.trim().length;
  // Do wczytania skryptów „Dodaj wpis” przeładowałoby stronę i skasowało treść.
  const hydrated = useClientValue(() => true, false);
  // Tekst wpisany przed wczytaniem skryptów wygrywa z zapisanym.
  const bodyInput = useEarlyInput<HTMLTextAreaElement>((element) => {
    if (element.value) changeBody(element.value);
    else setBody(readWishDraft(eventId).body);
  });
  const fileInput = useEarlyInput<HTMLInputElement>(takeFile);

  // Licznik i opis limitów mają być świeże od wejścia na formularz.
  useEffect(() => {
    void refreshLimits();
  }, [refreshLimits]);

  const changeBodyLater = useEffectEvent(changeBody);

  useEffect(() => {
    const saved = readWishDraft(eventId).attachment;
    if (!saved) return;
    let left = false;
    if (!picked.current) setRestoring(true);
    restored.current = withTimeout(heldAttachment(saved.uploadId), RESTORE_MS, {
      sending: false,
      file: null,
    }).then(({ sending, file }) => {
      if (left) return;
      setRestoring(false);
      if (sending) {
        // Wpis poszedł, zanim strona zniknęła: załącznik już się wysyła.
        // Czyścimy tylko ekran, a zapis zostaje do dotarcia pliku.
        alreadySent.current = true;
        if (typed.current) changeBodyLater(typed.current);
        else setBody("");
      } else if (picked.current) {
        // Nowy plik zastąpi zapisany w `pickFile`.
      } else if (file) {
        setAttachment({ uploadId: saved.uploadId, file });
      } else {
        saveWishDraft(eventId, { attachment: undefined });
        setErrors((previous) => ({
          ...previous,
          attachment: [`Wybierz załącznik ponownie (${saved.name}).`],
        }));
      }
    });
    return () => {
      left = true;
    };
  }, [eventId, heldAttachment]);

  /** Czysty formularz (z nowym `wishId`) zamiast zapisu wysłanego wpisu. */
  function startFresh() {
    if (!alreadySent.current) return;
    alreadySent.current = false;
    clearWishDraft(eventId);
  }

  // Zapis na bieżąco: ekran hasła albo przeładowanie może przyjść w każdej chwili.
  function changeBody(value: string) {
    typed.current = value;
    startFresh();
    setBody(value);
    saveWishDraft(eventId, { body: value });
  }

  function dropAttachment() {
    const saved = readWishDraft(eventId).attachment;
    if (saved) remove(saved.uploadId);
    saveWishDraft(eventId, { attachment: undefined });
    setAttachment(null);
  }

  async function pickFile(chosen: File | undefined) {
    if (!chosen) return;
    picked.current = true;
    setChecking(true);
    const problem = await checkLimits((current) =>
      checkMediaFile(
        { mime: resolveMime(chosen), sizeBytes: chosen.size },
        current,
      ),
    );
    // Załącznik wpisu, który już poszedł, musi dotrzeć: nie wolno go usunąć.
    await restored.current;
    startFresh();
    setChecking(false);
    setErrors((previous) => ({
      ...previous,
      attachment: problem ? [problem.message] : undefined,
    }));
    dropAttachment();
    if (problem) return;
    const uploadId = holdAttachment(chosen);
    saveWishDraft(eventId, { attachment: { uploadId, name: chosen.name } });
    setAttachment({ uploadId, file: chosen });
  }

  function takeFile(element: HTMLInputElement) {
    void pickFile(element.files?.[0]);
    element.value = "";
  }

  /**
   * Dodaje wpis pod identyfikatorem zapisanym w formularzu, więc ponowienie
   * po zgubionej odpowiedzi nie tworzy drugiego. Nowy identyfikator, gdy
   * zmienił się załącznik albo minął czas na poprawki.
   */
  async function send(input: {
    guestId: string;
    guestName: string;
    body: string;
    withAttachment: boolean;
  }): Promise<string> {
    const draft = readWishDraft(eventId);
    const sameShape =
      draft.sentWithAttachment === undefined ||
      draft.sentWithAttachment === input.withAttachment;
    const post = async (wishId: string) => {
      saveWishDraft(eventId, {
        wishId,
        sentWithAttachment: input.withAttachment,
      });
      await createWish(token, { ...input, wishId });
      return wishId;
    };
    try {
      return await post((sameShape && draft.wishId) || randomUuid());
    } catch (error) {
      const late =
        error instanceof ApiClientError && error.code === "EDIT_WINDOW_CLOSED";
      if (!late) throw error;
      return post(randomUuid());
    }
  }

  /** Błędy pól i fokus na pierwszym z nich. */
  function showFieldErrors(fieldErrors: FieldErrors) {
    // Od razu w DOM, żeby było na czym ustawić fokus.
    flushSync(() => {
      setErrors(fieldErrors);
      setPending(false);
    });
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setErrors({});
    setFormError(null);
    const parsed = createWishSchema.safeParse({
      guestId: getGuestId(),
      guestName: getGuestName(),
      body,
      withAttachment: attachment !== null,
    });
    const tooLong = await checkLimits((current) =>
      checkWishBody(body, current.wishMaxChars),
    );
    if (!parsed.success || tooLong) {
      const fieldErrors: FieldErrors = {};
      for (const issue of parsed.error?.issues ?? []) {
        const field = issue.path[0] as keyof FieldErrors;
        fieldErrors[field] = [...(fieldErrors[field] ?? []), issue.message];
      }
      if (tooLong) fieldErrors.body = [tooLong];
      showFieldErrors(fieldErrors);
      return;
    }

    try {
      const wishId = await send(parsed.data);
      if (attachment) {
        // Załącznik idzie wspólną kolejką wysyłek; wpis opublikuje się po jego dotarciu.
        const { guestName, body: text } = parsed.data;
        const queued = addFiles([attachment.file], {
          id: attachment.uploadId,
          wish: { id: wishId, guestName, body: text },
        });
        // Formularz czyścimy dopiero, gdy załącznik jest opisany jako
        // wysyłany: inaczej ubicie karty zgubiłoby go po cichu. Gdy się nie
        // da, zostaje, a wyczyści go dotarcie pliku.
        if (await withTimeout(queued, DESCRIBE_MS, false)) {
          clearWishDraft(eventId);
        }
      } else {
        clearWishDraft(eventId);
      }
      router.push(listPath);
    } catch (error) {
      // Włączono hasło: pokazujemy ekran hasła (wpis jest już zapamiętany).
      if (error instanceof ApiClientError && error.status === 401) {
        router.refresh();
      }
      const message = errorMessage(error, "Nie udało się dodać wpisu.");
      if (error instanceof ApiClientError && error.code === "WISH_TOO_LONG") {
        showFieldErrors({ body: [message] });
        void refreshLimits();
      } else {
        setFormError(message);
        setPending(false);
      }
    }
  }

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      className="flex flex-1 flex-col gap-5"
    >
      <GuestNameField label="Podpis" required errors={errors.guestName} />

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="wish-body">Życzenia</Label>
          <span
            className={cn(
              "text-xs",
              bodyLength > maxChars
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {bodyLength} / {maxChars}
          </span>
        </div>
        <Textarea
          id="wish-body"
          ref={bodyInput}
          value={body}
          onChange={(event) => changeBody(event.target.value)}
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
            (opcjonalnie, {describeUploadLimits(limits)})
          </span>
        </p>
        {attachment ? (
          <AttachmentPreview file={attachment.file} onRemove={dropAttachment} />
        ) : (
          <>
            <input
              id={fileInputId}
              ref={fileInput}
              type="file"
              accept="image/*,video/*"
              className="peer sr-only"
              disabled={checking || restoring}
              onChange={(event) => takeFile(event.target)}
            />
            <label
              htmlFor={fileInputId}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "cursor-pointer border-dashed peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
              )}
            >
              <ImagePlus aria-hidden />
              {(restoring && "Wczytywanie załącznika…") ||
                (checking && "Sprawdzanie pliku…") ||
                "Dodaj zdjęcie lub film"}
            </label>
          </>
        )}
        <FieldError role="alert" errors={errors.attachment} />
      </div>

      <div className="mt-auto flex flex-col gap-2 pt-2">
        <FormError>{formError}</FormError>
        <Button
          type="submit"
          size="lg"
          disabled={!hydrated || pending || checking || restoring}
        >
          {pending ? "Zapisywanie…" : "Dodaj wpis"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Możesz poprawić lub usunąć wpis przez 15 minut
        </p>
      </div>
    </form>
  );
}
