"use client";

import { ChevronDown, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusNotice } from "@/components/ui/status-notice";
import { LIMITS, type LimitName } from "@/lib/validation/limits";
import type { SettingsState } from "../actions";

type LimitValues = Record<LimitName, string>;

type FieldConfig = {
  label: string;
  /** Jedno zdanie o skutku limitu. */
  hint: string;
  /** Ostrzeżenie dla ryzykownej wartości. */
  warning?: { when(value: number): boolean; text: string };
};

const OLD_PHONES_WARNING = "Starsze telefony mogą przerwać zapis.";

const FIELDS: Record<LimitName, FieldConfig> = {
  photoMb: {
    label: "Największe zdjęcie (MB)",
    hint: "Większe zdjęcia zostaną odrzucone.",
  },
  videoMb: {
    label: "Największy film (MB)",
    hint: "Większe filmy zostaną odrzucone, a zerwana wysyłka zaczyna się od nowa.",
    warning: {
      when: (value) => value > LIMITS.videoMb.default,
      text: "Przy słabym internecie tak duże filmy mogą w ogóle nie dojść.",
    },
  },
  maxVideoSeconds: {
    label: "Limit długości filmu (sekundy)",
    hint: "Dłuższe filmy zostaną odrzucone.",
  },
  uploadsPerGuestHour: {
    label: "Pliki od jednego gościa na godzinę",
    hint: "Po przekroczeniu gość musi chwilę poczekać z kolejnymi plikami.",
  },
  uploadsPerNetworkHour: {
    label: "Pliki z jednej sieci na godzinę",
    hint: "Goście na Wi-Fi sali mają zwykle jeden wspólny adres, więc ten limit dzielą wszyscy.",
    warning: {
      when: (value) => value < LIMITS.uploadsPerNetworkHour.default,
      text: `Poniżej ${LIMITS.uploadsPerNetworkHour.default} goście na wspólnym Wi-Fi mogą razem wyczerpać limit i przez godzinę nie dodać żadnego pliku.`,
    },
  },
  wishesPerGuestHour: {
    label: "Wpisy od jednego gościa na godzinę",
    hint: "Po przekroczeniu gość musi chwilę poczekać z kolejnym wpisem.",
  },
  wishMaxChars: {
    label: "Najdłuższy wpis (znaki)",
    hint: "Dotyczy nowych i poprawianych wpisów; dodane wcześniej zostają w całości.",
  },
  sharePackFiles: {
    label: "Plików naraz na telefon",
    hint: "Tyle plików gość zapisuje w telefonie jednym naciśnięciem.",
    warning: {
      when: (value) => value > LIMITS.sharePackFiles.default,
      text: OLD_PHONES_WARNING,
    },
  },
  sharePackMb: {
    label: "Największa paczka na telefon (MB)",
    hint: "Większy wybór zostanie podzielony na kilka paczek.",
    warning: {
      when: (value) => value > LIMITS.sharePackMb.default,
      text: OLD_PHONES_WARNING,
    },
  },
  zipPackMb: {
    label: "Największa paczka ZIP (MB)",
    hint: "Na komputerze większy wybór zostanie podzielony na części.",
  },
};

export const LIMIT_SECTIONS: { title: string; names: LimitName[] }[] = [
  {
    title: "Limity dodawania",
    names: [
      "photoMb",
      "videoMb",
      "maxVideoSeconds",
      "uploadsPerGuestHour",
      "uploadsPerNetworkHour",
      "wishesPerGuestHour",
      "wishMaxChars",
    ],
  },
  {
    title: "Limity pobierania",
    names: ["sharePackFiles", "sharePackMb", "zipPackMb"],
  },
];

function LimitField({
  name,
  value,
  onChange,
  errors,
}: {
  name: LimitName;
  value: string;
  onChange: (value: string) => void;
  errors?: string[];
}) {
  const { label, hint, warning } = FIELDS[name];
  const { min, max, default: fallback } = LIMITS[name];
  const warned = value !== "" && warning?.when(Number(value));

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={name} className="leading-snug">
        {label}
      </Label>
      <Input
        id={name}
        name={name}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(errors)}
        aria-describedby={`${name}-error ${name}-hint`}
        className="sm:max-w-xs"
      />
      <FieldError id={`${name}-error`} errors={errors} />
      <div id={`${name}-hint`} className="text-sm text-muted-foreground">
        <p>
          {hint} Od {min} do {max}, domyślnie {fallback}.
        </p>
        {/* Region zostaje w DOM, żeby czytnik ogłosił ostrzeżenie. */}
        {warning && (
          <p
            aria-live="polite"
            className="mt-1 font-medium text-destructive empty:mt-0"
          >
            {warned && warning.text}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Zwijana grupa limitów. Zwinięte pola nadal się wysyłają, a sekcja z błędem
 * otwiera się sama po próbie zapisu.
 */
export function LimitSection({
  title,
  names,
  values,
  onChange,
  state,
  saving,
}: {
  title: string;
  names: LimitName[];
  values: LimitValues;
  onChange: (change: Partial<LimitValues>) => void;
  state: SettingsState;
  saving: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(state);
  /** Wynik zapisu, przy którym wstawiono domyślne (kolejny zapis chowa komunikat). */
  const [restored, setRestored] = useState<SettingsState | null>(null);
  if (seen !== state) {
    setSeen(state);
    if (names.some((name) => state.fieldErrors?.[name])) setOpen(true);
  }

  function restore() {
    onChange(
      Object.fromEntries(
        names.map((name) => [name, String(LIMITS[name].default)]),
      ),
    );
    setRestored(state);
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group rounded-lg border bg-background"
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 text-sm font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="flex flex-col gap-5 px-4 pt-1 pb-4">
        {names.map((name) => (
          <LimitField
            key={name}
            name={name}
            value={values[name]}
            onChange={(value) => onChange({ [name]: value })}
            errors={state.fieldErrors?.[name]}
          />
        ))}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={restore}
        >
          <RotateCcw aria-hidden />
          Przywróć domyślne
        </Button>
        <StatusNotice>
          {restored === state &&
            !saving &&
            "Wstawiono domyślne wartości. Zapisz ustawienia, żeby zaczęły obowiązywać."}
        </StatusNotice>
      </div>
    </details>
  );
}
