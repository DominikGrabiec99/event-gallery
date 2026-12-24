import type { KnipConfig } from "knip";

const config: KnipConfig = {
  entry: ["src/app/**/{page,layout,route,not-found,error,loading}.{ts,tsx}"],
  project: ["src/**/*.{ts,tsx,css}", "tests/**/*.ts"],
  // Alias Wranglera z tests/fake-r2/wrangler.jsonc (zbudowana aplikacja).
  paths: { "app-worker": ["./tests/fake-r2/app-worker.d.ts"] },
  // Decyzja (Faza 1): komponenty shadcn/ui zostają w oryginalnej postaci,
  // więc ich podkomponenty (np. CardFooter) mogą być chwilowo nieużywane.
  // Knip nadal pilnuje tu nieużywanych plików i zależności.
  ignoreIssues: {
    "src/components/ui/**": ["exports", "types"],
  },
  compilers: {
    // Śledzi @import w CSS (np. "tailwindcss"), żeby Knip widział użycie paczek.
    css: (text: string) => [...text.matchAll(/(?<=@)import[^;]+/g)].join("\n"),
  },
};

export default config;
