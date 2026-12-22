"use client";

import { useActionState, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EVENT_TYPES, type EventRecord } from "@/lib/db/schema";
import { createEventAction, type CreateEventState } from "../actions";
import { EVENT_TYPE_LABELS } from "../labels";
import { slugify, TOKEN_LENGTH } from "../ref";
import { FieldError, FormError } from "@/components/ui/field-error";

const TOKEN_PLACEHOLDER = "•".repeat(TOKEN_LENGTH);

export function EventForm({ origin }: { origin: string }) {
  const [state, formAction] = useActionState<CreateEventState, FormData>(
    createEventAction,
    {},
  );
  const [name, setName] = useState("");
  const [type, setType] = useState<EventRecord["type"]>("wedding");
  // Pola kontrolowane: React 19 czyści niekontrolowane pola po każdej akcji,
  // więc bez tego data znikałaby po błędzie walidacji.
  const [eventDate, setEventDate] = useState("");
  const [allowDownload, setAllowDownload] = useState(true);

  return (
    <form action={formAction} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Nazwa wyświetlana gościom</Label>
        <Input
          id="name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="np. Wesele Ani i Kuby"
          maxLength={80}
          required
          aria-invalid={Boolean(state.fieldErrors?.name)}
          aria-describedby="name-error link-preview"
        />
        <FieldError id="name-error" errors={state.fieldErrors?.name} />
        <p
          id="link-preview"
          className="text-sm break-all text-muted-foreground"
        >
          Link dla gości: {origin}/e/{slugify(name)}-{TOKEN_PLACEHOLDER}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Rodzaj</legend>
        <input type="hidden" name="type" value={type} />
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={2}
          value={type}
          onValueChange={(value) =>
            value && setType(value as EventRecord["type"])
          }
          className="w-full flex-wrap"
        >
          {EVENT_TYPES.map((eventType) => (
            <ToggleGroupItem key={eventType} value={eventType}>
              {EVENT_TYPE_LABELS[eventType]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldError errors={state.fieldErrors?.type} />
      </fieldset>

      <div className="flex flex-col gap-2 sm:max-w-xs">
        <Label htmlFor="eventDate">
          Data{" "}
          <span className="font-normal text-muted-foreground">
            (opcjonalnie)
          </span>
        </Label>
        <Input
          id="eventDate"
          name="eventDate"
          type="date"
          value={eventDate}
          onChange={(event) => setEventDate(event.target.value)}
          aria-invalid={Boolean(state.fieldErrors?.eventDate)}
          aria-describedby="eventDate-error"
        />
        <FieldError
          id="eventDate-error"
          errors={state.fieldErrors?.eventDate}
        />
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          name="allowDownload"
          checked={allowDownload}
          onChange={(event) => setAllowDownload(event.target.checked)}
          className="size-5 accent-primary"
        />
        Goście mogą pobierać pliki
      </label>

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
