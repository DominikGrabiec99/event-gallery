import { unstable_rethrow } from "next/navigation";
import {
  ADMIN_SESSION_MESSAGE,
  AdminSessionError,
} from "@/lib/api/admin-session";
import { apiFetch } from "@/lib/api/client";

/** true tylko przy pewnej odmowie; brak sieci to nie wygasła sesja. */
export async function isAdminSessionExpired(
  timeoutMs = 5_000,
): Promise<boolean> {
  try {
    await apiFetch("/api/admin/session", { fallbackMessage: "", timeoutMs });
    return false;
  } catch (error) {
    return error instanceof AdminSessionError;
  }
}

/**
 * Komunikat po wyjątku z Server Action: po błędzie nie wiadomo, czy to sieć,
 * czy sesja, więc pytamy serwer. Przekierowania Next przepuszczamy dalej.
 */
export async function actionFailure(
  error: unknown,
  offlineMessage: string,
): Promise<string> {
  unstable_rethrow(error);
  console.error(error);
  return (await isAdminSessionExpired())
    ? ADMIN_SESSION_MESSAGE
    : offlineMessage;
}
