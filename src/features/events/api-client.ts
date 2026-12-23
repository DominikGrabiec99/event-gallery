import { apiFetch, apiPostJson } from "@/lib/api/client";
import type { GuestLimits } from "@/lib/validation/limits";

/** Sprawdza hasło; po sukcesie przeglądarka dostaje ciasteczko dostępu. */
export function requestEventAccess(token: string, password: string) {
  return apiPostJson<void>(
    `/api/e/${token}/access`,
    { password },
    { fallbackMessage: "Nie udało się sprawdzić hasła. Spróbuj ponownie." },
  );
}

export function fetchGuestLimits(token: string): Promise<GuestLimits> {
  return apiFetch(`/api/e/${token}/limits`, {
    fallbackMessage: "Nie udało się sprawdzić limitów.",
    // Krótko: na odpowiedź czeka odmowa pliku albo wpisu.
    timeoutMs: 8_000,
  });
}
