import type { FormEvent } from "react";

/**
 * React 19 po akcji formularza wywołuje `form.reset()`, co przywraca także
 * kontrolowane checkboxy do stanu z pierwszego renderu. Pola trzyma nasz stan,
 * więc reset anulujemy.
 */
export const keepFieldsAfterAction = {
  onReset: (event: FormEvent) => event.preventDefault(),
};
