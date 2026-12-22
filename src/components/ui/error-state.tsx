"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Wspólny widok błędu dla plików error.tsx: polski komunikat + „Spróbuj ponownie”. */
export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-12"
    >
      <h1 className="text-2xl font-semibold">Coś poszło nie tak</h1>
      <p className="leading-relaxed text-muted-foreground">
        Nie udało się wczytać tej strony. Sprawdź połączenie z internetem i
        spróbuj ponownie.
      </p>
      <Button type="button" onClick={retry}>
        Spróbuj ponownie
      </Button>
    </div>
  );
}
