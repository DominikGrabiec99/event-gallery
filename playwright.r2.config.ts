/**
 * E2E na atrapie R2 (`tests/fake-r2`): presigned adresy na innym originie.
 * Wymaga gotowego `.open-next` (`npx opennextjs-cloudflare build`).
 */
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testDir: "tests/fake-r2",
  projects: base.projects?.filter((project) => project.name === "desktop"),
  webServer: {
    ...(base.webServer as object),
    command:
      "npm run db:migrate:local && npx wrangler dev -c tests/fake-r2/wrangler.jsonc --port 3000 --persist-to .wrangler/state",
    url: "http://localhost:3000/api/health",
    // Zwykły serwer na tym porcie nie ma atrapy.
    reuseExistingServer: false,
  },
});
