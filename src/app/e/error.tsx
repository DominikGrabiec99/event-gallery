"use client";

import { ErrorState } from "@/components/ui/error-state";

// Łapie także błędy layoutu /e/[eventRef] (np. niedostępna baza przy wczytywaniu wydarzenia).
export default function GuestError(
  props: React.ComponentProps<typeof ErrorState>,
) {
  // Strony gościa nie mają `main` w layoucie.
  return (
    <main>
      <ErrorState {...props} />
    </main>
  );
}
