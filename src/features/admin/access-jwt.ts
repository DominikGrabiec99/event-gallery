/** Weryfikacja tokenu Cloudflare Access (nagłówek `cf-access-jwt-assertion`). */
import { createRemoteJWKSet, jwtVerify } from "jose";

const CLOCK_TOLERANCE_S = 30;

/**
 * Jeden zestaw kluczy na domenę: jose trzyma w nim pobrane klucze. Na runtime
 * Workers nie współdzieli trwającego pobrania między żądaniami
 * (jwks/remote.js, `isCloudflareWorkers`).
 */
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function keySet(teamDomain: string) {
  let keys = keySets.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, keys);
  }
  return keys;
}

/** Rzuca dla każdego tokenu, którego nie wystawił nasz Access dla tej aplikacji. */
export async function verifyAccessJwt(
  token: string,
  { teamDomain, audience }: { teamDomain: string; audience: string },
): Promise<void> {
  await jwtVerify(token, keySet(teamDomain), {
    algorithms: ["RS256"],
    issuer: teamDomain,
    audience,
    requiredClaims: ["exp", "iat"],
    clockTolerance: CLOCK_TOLERANCE_S,
  });
}
