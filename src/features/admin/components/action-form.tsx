"use client";

import { useState } from "react";
import { FormError } from "@/components/ui/field-error";
import { OFFLINE_MESSAGE } from "../call-action";
import { actionFailure } from "../session-check";

/**
 * Formularz z jedną Server Action. Wyjątek (brak sieci, wygasła sesja) pokazuje
 * nad przyciskami zamiast ogólnego ekranu błędu.
 */
export function ActionForm({
  action,
  onDone,
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  onDone?: () => void;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);

  async function submit(formData: FormData) {
    setError(null);
    try {
      await action(formData);
    } catch (failure) {
      setError(await actionFailure(failure, OFFLINE_MESSAGE));
      return;
    }
    onDone?.();
  }

  return (
    <form action={submit} className="flex flex-col gap-3">
      <FormError>{error}</FormError>
      {children}
    </form>
  );
}
