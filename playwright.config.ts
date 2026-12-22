import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;

// E2E_TARGET=worker: testy na buildzie OpenNext w lokalnym runtime Workers
// (jak produkcja, stabilniejsze w CI). Domyślnie: szybki `next dev`.
const SERVER_COMMAND =
  process.env.E2E_TARGET === "worker"
    ? `npx opennextjs-cloudflare build && npx wrangler dev --port ${PORT}`
    : "npm run dev";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    { name: "iphone", use: { ...devices["iPhone 14"] } },
    { name: "pixel", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npm run db:migrate:local && ${SERVER_COMMAND}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
