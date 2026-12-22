import { sql } from "drizzle-orm";
import { apiError } from "@/lib/api/errors";
import { getDb } from "@/lib/db/client";
import { getStorage, getStorageDriver } from "@/lib/storage";

// Zawsze dynamicznie: sprawdza bindingi przy każdym żądaniu, nigdy przy buildzie.
export const dynamic = "force-dynamic";

/** Sprawdza, czy bindingi D1 i storage działają (lokalnie i po deployu). */
export async function GET() {
  try {
    await getDb().run(sql`select 1`);
    await getStorage().head("health-check");
    return Response.json({ ok: true, storage: getStorageDriver() });
  } catch (error) {
    console.error("Health check failed", error);
    return apiError(503, "UNHEALTHY", "Usługa jest chwilowo niedostępna.");
  }
}
