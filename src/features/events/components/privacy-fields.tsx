import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatEventDate } from "@/lib/format/date";
import { retentionMonthsSchema } from "@/lib/validation/events";
import type { SettingsState } from "../actions";
import { retentionEnd } from "../retention";

type PrivacyValues = { retentionMonths: string; organizerContact: string };

/** Do kiedy trzymać pliki i jak goście mogą się skontaktować. */
export function PrivacyFields({
  values,
  eventDate,
  onChange,
  errors,
}: {
  values: PrivacyValues;
  eventDate: string;
  onChange: (change: Partial<PrivacyValues>) => void;
  errors: SettingsState["fieldErrors"];
}) {
  const months = retentionMonthsSchema.safeParse(values.retentionMonths);

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 text-lg font-semibold">
        Prywatność i kontakt
      </legend>
      <div className="flex flex-col gap-2">
        <Label htmlFor="retentionMonths" className="leading-snug">
          Ile miesięcy po wydarzeniu trzymać pliki
        </Label>
        <Input
          id="retentionMonths"
          name="retentionMonths"
          type="number"
          inputMode="numeric"
          value={values.retentionMonths}
          onChange={(event) =>
            onChange({ retentionMonths: event.target.value })
          }
          aria-invalid={Boolean(errors?.retentionMonths)}
          aria-describedby="retentionMonths-error retentionMonths-info"
          className="sm:max-w-xs"
        />
        <FieldError
          id="retentionMonths-error"
          errors={errors?.retentionMonths}
        />
        <div
          id="retentionMonths-info"
          className="text-sm text-muted-foreground"
        >
          <p>Goście zobaczą tę liczbę. Nic nie kasuje się automatycznie.</p>
          <p className="font-medium text-foreground">
            {!eventDate
              ? "Ustaw datę wydarzenia, żeby zobaczyć, do kiedy to będzie."
              : months.success &&
                `Planowany koniec: ${formatEventDate(retentionEnd(eventDate, months.data))}.`}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:max-w-sm">
        <Label htmlFor="organizerContact">
          Kontakt dla gości{" "}
          <span className="font-normal text-muted-foreground">
            (opcjonalnie)
          </span>
        </Label>
        <Input
          id="organizerContact"
          name="organizerContact"
          value={values.organizerContact}
          onChange={(event) =>
            onChange({ organizerContact: event.target.value })
          }
          placeholder="e-mail albo telefon"
          aria-invalid={Boolean(errors?.organizerContact)}
          aria-describedby="organizerContact-error organizerContact-info"
        />
        <FieldError
          id="organizerContact-error"
          errors={errors?.organizerContact}
        />
        <p id="organizerContact-info" className="text-sm text-muted-foreground">
          Pokazujemy go na stronie „Twoje zdjęcia i dane”, przy haśle dopiero po
          jego wpisaniu.
        </p>
      </div>
    </fieldset>
  );
}
