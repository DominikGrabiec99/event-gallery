"use client";

import { useState } from "react";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { useEarlyInput } from "@/lib/hooks/use-early-input";
import {
  GUEST_NAME_MAX_LENGTH,
  getGuestName,
  setGuestName,
} from "@/lib/guest/identity";

/**
 * Imię gościa zapisywane od razu w przeglądarce (wspólne dla wysyłki i księgi gości).
 * Aktualną wartość czyta się przez `getGuestName()`.
 */
export function GuestNameField({
  label = "Jak masz na imię?",
  required = false,
  errors,
}: {
  label?: string;
  required?: boolean;
  errors?: string[];
}) {
  // Zapisane imię czytamy dopiero w przeglądarce (na serwerze: pusty napis).
  const storedName = useClientValue(getGuestName, "");
  const [editedName, setEditedName] = useState<string | null>(null);

  function save(name: string) {
    setEditedName(name);
    setGuestName(name);
  }
  const input = useEarlyInput<HTMLInputElement>((element) => {
    if (element.value) save(element.value);
  });

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="guest-name">
        {label}{" "}
        {!required && (
          <span className="font-normal text-muted-foreground">
            (opcjonalnie)
          </span>
        )}
      </Label>
      <Input
        id="guest-name"
        ref={input}
        value={editedName ?? storedName}
        maxLength={GUEST_NAME_MAX_LENGTH}
        autoComplete="given-name"
        placeholder="np. Ania"
        required={required}
        aria-invalid={Boolean(errors?.length)}
        aria-describedby={errors?.length ? "guest-name-error" : undefined}
        onChange={(event) => save(event.target.value)}
      />
      <FieldError id="guest-name-error" errors={errors} />
    </div>
  );
}
