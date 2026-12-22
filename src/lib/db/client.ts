import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";
import { getEnv } from "@/lib/cloudflare/env";

/** Klient Drizzle dla bieżącego żądania (binding D1 `DB`). */
export function getDb() {
  return drizzle(getEnv().DB, { schema });
}

export type Db = ReturnType<typeof getDb>;
