import { apiPostJson } from "@/lib/api/client";

/** Sprawdza hasło; po sukcesie przeglądarka dostaje ciasteczko dostępu. */
export function requestEventAccess(token: string, password: string) {
  return apiPostJson<void>(
    `/api/e/${token}/access`,
    { password },
    { fallbackMessage: "Nie udało się sprawdzić hasła. Spróbuj ponownie." },
  );
}
