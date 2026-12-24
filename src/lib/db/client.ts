import { getEnv } from "@/lib/cloudflare/env";
import { createDb } from "./create";

export type { Db } from "./create";

/** Klient Drizzle dla bieżącego żądania (binding D1 `DB`). */
export function getDb() {
  return createDb(getEnv().DB);
}
