"use client";

import { useActionState, useState } from "react";
import { z } from "zod";
import { actionFailure } from "@/features/admin/session-check";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusNotice } from "@/components/ui/status-notice";
import { SubmitButton } from "@/components/ui/submit-button";
import { EVENT_STATUSES } from "@/lib/db/schema";
import { parseWarsawInput } from "@/lib/format/date";
import { useNow } from "@/lib/hooks/use-now";
import { eventSettingsSchema } from "@/lib/validation/events";
import { updateSettingsAction, type SettingsState } from "../actions";
import { EVENT_STATUS_LABELS } from "../labels";
import type { SettingsValues } from "../settings";
import { CheckboxField } from "./checkbox-field";
import { keepFieldsAfterAction } from "./keep-fields";
import { ChoiceField, EventFields } from "./event-fields";
import { LIMIT_SECTIONS, LimitSection } from "./limit-fields";
import { PrivacyFields } from "./privacy-fields";

const SAVE_FAILED =
  "Nie udało się zapisać ustawień. Sprawdź internet i spróbuj ponownie.";

/** Ta sama walidacja w przeglądarce, potem zapis na serwerze. */
async function save(
  _previous: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const parsed = eventSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  try {
    return await updateSettingsAction(formData);
  } catch (error) {
    return { formError: await actionFailure(error, SAVE_FAILED) };
  }
}

export function SettingsForm({
  eventId,
  initial,
}: {
  eventId: string;
  initial: SettingsValues;
}) {
  const [state, formAction, pending] = useActionState(save, {});
  const [values, setValues] = useState(initial);
  const now = useNow();
  /** Wynik zapisu, po którym coś już zmieniono (chowa potwierdzenie). */
  const [outdated, setOutdated] = useState<SettingsState | null>(null);
  const change = (next: Partial<SettingsValues>) => {
    setValues((all) => ({ ...all, ...next }));
    setOutdated(state);
  };
  const closed =
    values.uploadClosesAt !== "" &&
    parseWarsawInput(values.uploadClosesAt) <= now;

  return (
    <form
      action={formAction}
      {...keepFieldsAfterAction}
      className="flex max-w-2xl flex-col gap-6"
      noValidate
    >
      <input type="hidden" name="id" value={eventId} />
      <EventFields
        values={values}
        onChange={change}
        errors={state.fieldErrors}
        nameHint="Zmiana nazwy nie zmienia linku ani kodów QR."
      />

      <ChoiceField
        legend="Status"
        name="status"
        options={EVENT_STATUSES}
        labels={EVENT_STATUS_LABELS}
        value={values.status}
        onChange={(status) => change({ status })}
      />
      <p className="-mt-4 text-sm text-muted-foreground">
        „Zakończone” zamyka wysyłanie, a galeria zostaje dostępna.
      </p>

      <div className="flex flex-col gap-2 sm:max-w-xs">
        <Label htmlFor="uploadClosesAt">
          Zamknij wysyłanie{" "}
          <span className="font-normal text-muted-foreground">
            (czas polski, opcjonalnie)
          </span>
        </Label>
        <Input
          id="uploadClosesAt"
          name="uploadClosesAt"
          type="datetime-local"
          value={values.uploadClosesAt}
          onChange={(event) => change({ uploadClosesAt: event.target.value })}
          aria-invalid={Boolean(state.fieldErrors?.uploadClosesAt)}
          aria-describedby="uploadClosesAt-error uploadClosesAt-info"
        />
        <FieldError
          id="uploadClosesAt-error"
          errors={state.fieldErrors?.uploadClosesAt}
        />
        <p id="uploadClosesAt-info" className="text-sm text-muted-foreground">
          {closed && "Ta data już minęła — wysyłanie jest zamknięte."}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <CheckboxField
          name="allowDownload"
          label="Goście mogą pobierać pliki"
          checked={values.allowDownload}
          onChange={(allowDownload) => change({ allowDownload })}
        />
        <CheckboxField
          name="requireApproval"
          label="Pliki i wpisy wymagają mojej akceptacji"
          hint="Wyłączenie nie publikuje tego, co już czeka — zatwierdź to w moderacji."
          checked={values.requireApproval}
          onChange={(requireApproval) => change({ requireApproval })}
        />
        <CheckboxField
          name="showAuthor"
          label="Pokazuj gościom podpisy autorów"
          checked={values.showAuthor}
          onChange={(showAuthor) => change({ showAuthor })}
        />
        <CheckboxField
          name="guestbookEnabled"
          label="Księga gości włączona"
          checked={values.guestbookEnabled}
          onChange={(guestbookEnabled) => change({ guestbookEnabled })}
        />
      </div>

      <PrivacyFields
        values={values}
        eventDate={values.eventDate}
        onChange={change}
        errors={state.fieldErrors}
      />

      <div className="flex flex-col gap-3">
        {LIMIT_SECTIONS.map((section) => (
          <LimitSection
            key={section.title}
            {...section}
            values={values}
            onChange={change}
            state={state}
            saving={pending}
          />
        ))}
      </div>

      <div className="sticky bottom-0 flex flex-col gap-2 bg-muted py-3">
        <FormError>
          {state.formError ??
            (state.fieldErrors &&
              state !== outdated &&
              "Popraw zaznaczone pola i zapisz ponownie.")}
        </FormError>
        <StatusNotice>
          {state.saved &&
            state !== outdated &&
            !pending &&
            "Zapisano ustawienia."}
        </StatusNotice>
        {/* Własna warstwa: bez niej Chrome przy DPR 2,625 (Pixel 7) rysuje
            kolorem przycisku cienką linię na krawędziach przyklejonego paska. */}
        <SubmitButton size="lg" className="transform-gpu">
          Zapisz ustawienia
        </SubmitButton>
      </div>
    </form>
  );
}
