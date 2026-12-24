import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;

// E2E_TARGET=worker: testy na buildzie OpenNext w lokalnym runtime Workers
// (jak produkcja, stabilniejsze w CI). `prebuilt`: to samo na gotowym już
// katalogu `.open-next` (CI buduje raz). Domyślnie: szybki `next dev`.
const WORKER = `npx wrangler dev --port ${PORT}`;
const SERVER_COMMANDS: Record<string, string> = {
  worker: `npx opennextjs-cloudflare build && ${WORKER}`,
  prebuilt: WORKER,
};
const SERVER_COMMAND =
  SERVER_COMMANDS[process.env.E2E_TARGET ?? ""] ?? "npm run dev";

/** Testy samego API (`@api`) nie zależą od urządzenia: biegną raz, na desktopie. */
const DEVICE_ONLY = { grepInvert: /@api/ };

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
    { name: "iphone", use: { ...devices["iPhone 14"] }, ...DEVICE_ONLY },
    { name: "pixel", use: { ...devices["Pixel 7"] }, ...DEVICE_ONLY },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npm run db:migrate:local && ${SERVER_COMMAND}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
