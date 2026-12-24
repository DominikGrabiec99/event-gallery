import { sql } from "drizzle-orm";
import { apiError } from "@/lib/api/errors";
import { configProblems } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";
import { getDb } from "@/lib/db/client";
import { getStorage, getStorageDriver } from "@/lib/storage";

// Zawsze dynamicznie: sprawdza bindingi przy każdym żądaniu, nigdy przy buildzie.
export const dynamic = "force-dynamic";

const unhealthy = () =>
  apiError(503, "UNHEALTHY", "Usługa jest chwilowo niedostępna.");

/** Sprawdza konfigurację oraz bindingi D1 i storage (lokalnie i po deployu). */
export async function GET() {
  try {
    const problems = configProblems(getEnv());
    if (problems.length) {
      // Same nazwy, i tylko do logu.
      console.error("Brak albo błędna konfiguracja:", problems.join(", "));
      return unhealthy();
    }
    await getDb().run(sql`select 1`);
    await getStorage().head("health-check");
    return Response.json({ ok: true, storage: getStorageDriver() });
  } catch (error) {
    console.error("Health check failed", error);
    return unhealthy();
  }
}
