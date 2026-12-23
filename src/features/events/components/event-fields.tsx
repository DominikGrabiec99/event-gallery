import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EVENT_TYPES, type EventRecord } from "@/lib/db/schema";
import { EVENT_TYPE_LABELS } from "../labels";

/** Wybór jednej z kilku opcji; wartość trafia do formularza pod `name`. */
export function ChoiceField<T extends string>({
  legend,
  name,
  options,
  labels,
  value,
  onChange,
  errors,
}: {
  legend: string;
  name: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
  errors?: string[];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <input type="hidden" name={name} value={value} />
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={2}
        value={value}
        onValueChange={(next) => next && onChange(next as T)}
        className="w-full flex-wrap"
      >
        {options.map((option) => (
          <ToggleGroupItem key={option} value={option}>
            {labels[option]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldError errors={errors} />
    </fieldset>
  );
}

type EventFieldValues = {
  name: string;
  type: EventRecord["type"];
  eventDate: string;
};

/**
 * Nazwa, rodzaj i data — wspólne dla tworzenia i ustawień. Pola kontrolowane:
 * React 19 czyści niekontrolowane po każdej akcji.
 */
export function EventFields({
  values,
  onChange,
  errors,
  nameHint,
}: {
  values: EventFieldValues;
  onChange: (change: Partial<EventFieldValues>) => void;
  errors?: Partial<Record<keyof EventFieldValues, string[]>>;
  /** Tekst pod nazwą (np. podgląd linku). */
  nameHint: React.ReactNode;
}) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Nazwa wyświetlana gościom</Label>
        <Input
          id="name"
          name="name"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="np. Wesele Ani i Kuby"
          maxLength={80}
          required
          aria-invalid={Boolean(errors?.name)}
          aria-describedby="name-error name-hint"
        />
        <FieldError id="name-error" errors={errors?.name} />
        <p id="name-hint" className="text-sm break-all text-muted-foreground">
          {nameHint}
        </p>
      </div>

      <ChoiceField
        legend="Rodzaj"
        name="type"
        options={EVENT_TYPES}
        labels={EVENT_TYPE_LABELS}
        value={values.type}
        onChange={(type) => onChange({ type })}
        errors={errors?.type}
      />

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
          value={values.eventDate}
          onChange={(event) => onChange({ eventDate: event.target.value })}
          aria-invalid={Boolean(errors?.eventDate)}
          aria-describedby="eventDate-error"
        />
        <FieldError id="eventDate-error" errors={errors?.eventDate} />
      </div>
    </>
  );
}
