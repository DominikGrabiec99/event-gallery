"use client";

import { useActionState, useState } from "react";
import { FormError } from "@/components/ui/field-error";
import { SubmitButton } from "@/components/ui/submit-button";
import type { EventRecord } from "@/lib/db/schema";
import { createEventAction, type CreateEventState } from "../actions";
import { slugify, TOKEN_LENGTH } from "../ref";
import { CheckboxField } from "./checkbox-field";
import { EventFields } from "./event-fields";
import { keepFieldsAfterAction } from "./keep-fields";

const TOKEN_PLACEHOLDER = "•".repeat(TOKEN_LENGTH);

export function EventForm({ origin }: { origin: string }) {
  const [state, formAction] = useActionState<CreateEventState, FormData>(
    createEventAction,
    {},
  );
  // Pola kontrolowane: bez tego data znikałaby po błędzie walidacji.
  const [values, setValues] = useState({
    name: "",
    type: "wedding" as EventRecord["type"],
    eventDate: "",
  });
  const [allowDownload, setAllowDownload] = useState(true);

  return (
    <form
      action={formAction}
      {...keepFieldsAfterAction}
      className="flex flex-col gap-6"
      noValidate
    >
      <EventFields
        values={values}
        onChange={(change) => setValues((all) => ({ ...all, ...change }))}
        errors={state.fieldErrors}
        nameHint={`Link dla gości: ${origin}/e/${slugify(values.name)}-${TOKEN_PLACEHOLDER}`}
      />

      <CheckboxField
        name="allowDownload"
        label="Goście mogą pobierać pliki"
        checked={allowDownload}
        onChange={setAllowDownload}
      />

      <FormError>{state.formError}</FormError>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <SubmitButton name="intent" value="draft" variant="outline" size="lg">
          Zapisz szkic
        </SubmitButton>
        <SubmitButton name="intent" value="active" size="lg">
          Utwórz i aktywuj
        </SubmitButton>
      </div>
    </form>
  );
}
