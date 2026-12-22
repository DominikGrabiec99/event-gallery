"use client";

import type * as React from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

type SubmitButtonProps = Omit<React.ComponentProps<typeof Button>, "type"> & {
  /** Tekst w trakcie wysyłania; domyślnie „Zapisywanie…”. */
  pendingLabel?: string;
};

/**
 * Przycisk wysyłający formularz: zablokowany w trakcie akcji (brak podwójnego
 * wysłania). Gdy formularz ma kilka przycisków z `name`/`value`, tekst
 * „w trakcie” pokazuje tylko ten, który został kliknięty.
 */
export function SubmitButton({
  children,
  pendingLabel = "Zapisywanie…",
  name,
  value,
  ...props
}: SubmitButtonProps) {
  const { pending, data } = useFormStatus();
  const isThisButton = !name || data?.get(name) === value;
  return (
    <Button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      aria-busy={pending}
      {...props}
    >
      {pending && isThisButton ? pendingLabel : children}
    </Button>
  );
}
