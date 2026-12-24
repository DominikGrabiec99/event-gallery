/**
 * Nagłówki bezpieczeństwa odpowiedzi Workera. Pliki statyczne omijają Workera,
 * ich nagłówki są w `public/_headers`. Nowe źródło plików albo połączeń wymaga
 * dopisania do CSP.
 */
import {
  ConfigError,
  readAppEnv,
  readStorageConfig,
} from "@/lib/cloudflare/config";

/** Błędna konfiguracja niczego nie poszerza (i tak nie ma jej czym obsłużyć). */
function read<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
}

/** Skrypty i style `unsafe-inline`: Next wstawia je w HTML bez nonce. */
function contentSecurityPolicy(storageOrigin: string | null): string {
  const files = storageOrigin ? [storageOrigin] : [];
  const directives = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "blob:", "data:", ...files],
    "media-src": ["'self'", "blob:", ...files],
    "connect-src": ["'self'", ...files],
    // Pobieranie z obcej domeny idzie przez ukrytą ramkę.
    "frame-src": storageOrigin ? files : ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(env: object): Record<string, string> {
  const storage = read(() => readStorageConfig(env));
  return {
    "content-security-policy": contentSecurityPolicy(
      storage?.driver === "r2" ? storage.endpoint : null,
    ),
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "permissions-policy":
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    ...(read(() => readAppEnv(env)) === "production" && {
      "strict-transport-security": "max-age=31536000",
    }),
  };
}

/** Te same treść (strumień) i status, z dołożonymi nagłówkami. */
export function withSecurityHeaders(response: Response, env: object): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(securityHeaders(env))) {
    secured.headers.set(name, value);
  }
  return secured;
}
