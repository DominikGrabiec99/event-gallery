/** Wspólne dla testów strukturalnych, które wywołują każdą trasę z katalogu. */
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { NextRequest } from "next/server";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

type Handler = (
  request: NextRequest,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response>;

/** Wszystkie `route.ts` pod `src/app/<base>`; nowe trasy trafiają tu same. */
export function findRoutes(base: string) {
  const root = fileURLToPath(new URL(`../../src/app/${base}`, import.meta.url));
  const routes = readdirSync(root, {
    recursive: true,
    encoding: "utf8",
  }).filter((file) => /(^|\/)route\.[jt]sx?$/.test(file));

  /** Każda metoda trasy jako gotowe do wywołania `call()`. */
  async function handlers(
    file: string,
    request: (method: string) => NextRequest,
    params: Record<string, string>,
  ) {
    const route = (await import(
      pathToFileURL(`${root}/${file}`).href
    )) as Record<string, Handler>;
    return METHODS.filter((method) => method in route).map((method) => ({
      method,
      call: () =>
        route[method](request(method), { params: Promise.resolve(params) }),
    }));
  }

  return { routes, handlers };
}
