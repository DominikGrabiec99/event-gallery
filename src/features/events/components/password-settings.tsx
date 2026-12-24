"use client";

import { useActionState, useState } from "react";
import { z } from "zod";
import { callAction } from "@/features/admin/call-action";
import { actionFailure } from "@/features/admin/session-check";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { StatusNotice } from "@/components/ui/status-notice";
import { SubmitButton } from "@/components/ui/submit-button";
import { PASSWORD_LENGTH, setPasswordSchema } from "@/lib/validation/password";
import {
  removePasswordAction,
  setPasswordAction,
  type PasswordState,
} from "../actions";
import { keepFieldsAfterAction } from "./keep-fields";

const SAVE_FAILED =
  "Nie udało się zapisać hasła. Sprawdź internet i spróbuj ponownie.";

/** Opcjonalne hasło wydarzenia: ustawienie, zmiana i usunięcie. */
export function PasswordSettings({
  eventId,
  enabled,
}: {
  eventId: string;
  enabled: boolean;
}) {
  const [password, setPassword] = useState("");
  const [removed, setRemoved] = useState(false);

  async function save(
    _previous: PasswordState,
    formData: FormData,
  ): Promise<PasswordState> {
    setRemoved(false);
    const parsed = setPasswordSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) {
      return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
    }
    try {
      const result = await setPasswordAction(formData);
      if (result.saved) setPassword("");
      return result;
    } catch (error) {
      return { formError: await actionFailure(error, SAVE_FAILED) };
    }
  }

  const [state, formAction, pending] = useActionState(save, {});
  const errors = state.fieldErrors?.password;

  async function remove() {
    await callAction(() => removePasswordAction(eventId));
    setRemoved(true);
  }

  return (
    <section
      aria-labelledby="password-heading"
      className="flex max-w-2xl flex-col gap-4 border-t pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="password-heading" className="text-lg font-semibold">
          Hasło
        </h2>
        <p className="text-sm font-medium">
          {enabled
            ? "Włączone: goście muszą wpisać hasło."
            : "Wyłączone: wystarczy link albo kod QR."}
        </p>
        <p id="password-info" className="text-sm text-muted-foreground">
          Bez hasła nie da się zobaczyć ani dodać niczego.
          {enabled && " Po zmianie goście będą musieli wpisać je ponownie."} Nie
          używaj daty wydarzenia ani „123456”.
        </p>
      </div>

      <form
        action={formAction}
        {...keepFieldsAfterAction}
        noValidate
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="id" value={eventId} />
        <div className="flex flex-col gap-2 sm:max-w-sm">
          <Label htmlFor="new-password">
            {enabled ? "Nowe hasło" : "Hasło dla gości"}{" "}
            <span className="font-normal text-muted-foreground">
              (co najmniej {PASSWORD_LENGTH.min} znaków)
            </span>
          </Label>
          <PasswordInput
            id="new-password"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(errors)}
            aria-describedby="new-password-error password-info"
          />
          <FieldError id="new-password-error" role="alert" errors={errors} />
        </div>
        <FormError>{state.formError}</FormError>
        <StatusNotice>
          {!pending &&
            ((removed && "Usunięto hasło.") ||
              (state.saved && password === "" && "Zapisano hasło."))}
        </StatusNotice>
        <SubmitButton className="self-start">
          {enabled ? "Zmień hasło" : "Ustaw hasło"}
        </SubmitButton>
      </form>

      {enabled && (
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="self-start text-destructive">
              Usuń hasło
            </Button>
          }
          title="Usunąć hasło?"
          description="Każdy, kto ma link albo kod QR, zobaczy i doda pliki bez hasła."
          confirmLabel="Tak, usuń hasło"
          onConfirm={remove}
        />
      )}
    </section>
  );
}
