import type { ActionResult } from "./moderation";
import { actionFailure } from "./session-check";

export const OFFLINE_MESSAGE =
  "Nie udało się połączyć z serwerem. Sprawdź internet i spróbuj ponownie.";

/** Wywołanie Server Action; niepowodzenie zamienia na błąd z polskim komunikatem. */
export async function callAction<T>(
  action: () => Promise<ActionResult<T>>,
): Promise<{ ok: true } & T> {
  let result: ActionResult<T>;
  try {
    result = await action();
  } catch (error) {
    throw new Error(await actionFailure(error, OFFLINE_MESSAGE));
  }
  if (!result.ok) throw new Error(result.message);
  return result;
}
