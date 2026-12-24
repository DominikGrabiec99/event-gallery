/**
 * Wejście Workera: aplikacja zbudowana przez OpenNext (`app-worker`, alias
 * w wrangler.jsonc) z nagłówkami bezpieczeństwa i nocnym cronem.
 */
import app from "app-worker";
import { runSweep } from "@/features/cron/sweep";
import { withSecurityHeaders } from "@/lib/http/security-headers";

// OpenNext eksportuje też klasy Durable Objects — zostają dostępne.
export * from "app-worker";

const worker = {
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await app.fetch!(request, env, ctx), env);
  },

  async scheduled(_controller, env) {
    const summary = await runSweep(env);
    console.log("cron", JSON.stringify(summary));
    // Cloudflare oznaczy przebieg jako nieudany.
    if (summary.errors > 0) throw new Error(`cron: błędy: ${summary.errors}`);
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default worker;
