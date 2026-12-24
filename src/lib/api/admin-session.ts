/**
 * Sesja Cloudflare Access w przeglądarce. Po jej wygaśnięciu `/api/admin/*`
 * odpowiada przekierowaniem na logowanie w innej domenie (CORS zrobiłby z tego
 * „brak sieci”), 401 albo 404 bez naszego kodu błędu.
 */
export const ADMIN_SESSION_MESSAGE =
  "Sesja wygasła. Zaloguj się w nowej karcie i spróbuj ponownie.";

export class AdminSessionError extends Error {
  constructor() {
    super(ADMIN_SESSION_MESSAGE);
    this.name = "AdminSessionError";
  }
}

/** Nasze 404 (np. „nie ma wydarzenia”) zawsze ma JSON z kodem błędu. */
async function hasErrorCode(response: Response): Promise<boolean> {
  try {
    const body = (await response.clone().json()) as {
      error?: { code?: string };
    };
    return Boolean(body.error?.code);
  } catch {
    return false;
  }
}

/** `fetch`, który dla API panelu rozpoznaje wygasłą sesję. */
export async function sessionFetch(
  url: string,
  init: RequestInit,
): Promise<Response> {
  if (!url.startsWith("/api/admin/")) return fetch(url, init);
  const response = await fetch(url, { ...init, redirect: "manual" });
  if (
    response.type === "opaqueredirect" ||
    response.status === 401 ||
    (response.status === 404 && !(await hasErrorCode(response)))
  ) {
    throw new AdminSessionError();
  }
  return response;
}
