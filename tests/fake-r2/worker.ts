/**
 * Atrapa R2 do testów e2e: ten sam Worker co aplikacja, ale pod
 * `127.0.0.1` udaje endpoint S3 (inny origin niż `localhost`, więc działa
 * prawdziwy CORS). Sprawdza podpis i ważność, pliki trzyma w tym samym
 * lokalnym bindingu. Cała reszta ruchu trafia do aplikacji.
 */
import corsRules from "../../r2-cors.json";
import app from "../../src/worker";
import { verifyPresigned } from "../helpers/sigv4";

const APP_ORIGIN = "http://localhost:3000";

const [rule] = corsRules.rules;

/** Produkcyjna reguła CORS bucketu, tylko z adresem testowym. */
const CORS = {
  "access-control-allow-origin": APP_ORIGIN,
  "access-control-allow-methods": rule.allowed.methods.join(", "),
  "access-control-allow-headers": rule.allowed.headers.join(", "),
  "access-control-expose-headers": rule.exposeHeaders.join(", "),
  vary: "origin",
};

async function serveObject(
  request: Request,
  env: CloudflareEnv,
): Promise<Response> {
  const origin = request.headers.get("origin");
  const allowed = origin === APP_ORIGIN;
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: allowed ? 204 : 403,
      headers: allowed ? CORS : {},
    });
  }
  const refusal = verifyPresigned(
    { method: request.method, url: request.url, headers: request.headers },
    {
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
    },
  );
  // Jak R2: odmowa (np. ExpiredRequest) nie ma nagłówków CORS, więc `fetch`
  // widzi tylko błąd sieci.
  if (refusal) return new Response(refusal, { status: 403 });

  const respond = (
    body: BodyInit | null,
    status: number,
    headers: Record<string, string> = {},
  ) =>
    new Response(body, {
      status,
      headers: { ...headers, ...(allowed && CORS) },
    });

  const url = new URL(request.url);
  const prefix = `/${env.R2_BUCKET_NAME}/`;
  if (!url.pathname.startsWith(prefix)) return respond("bucket", 404);
  const key = decodeURIComponent(url.pathname.slice(prefix.length));

  if (request.method === "PUT") {
    const contentType = request.headers.get("content-type")!;
    await env.MEDIA.put(key, await request.arrayBuffer(), {
      httpMetadata: { contentType },
    });
    return respond(null, 200);
  }
  const object = await env.MEDIA.get(key);
  if (!object) return respond("not found", 404);
  const headers: Record<string, string> = {
    "content-length": String(object.size),
  };
  for (const name of ["content-type", "content-disposition", "cache-control"]) {
    const value = url.searchParams.get(`response-${name}`);
    if (value) headers[name] = value;
  }
  return respond(object.body, 200, headers);
}

const worker: ExportedHandler<CloudflareEnv> = {
  fetch(request, env, ctx) {
    return new URL(request.url).hostname === "127.0.0.1"
      ? serveObject(request, env)
      : app.fetch(request, env, ctx);
  },
};

export default worker;
