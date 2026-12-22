import type { KnipConfig } from "knip";

const config: KnipConfig = {
  entry: ["src/app/**/{page,layout,route,not-found,error,loading}.{ts,tsx}"],
  project: ["src/**/*.{ts,tsx,css}", "tests/**/*.ts"],
  compilers: {
    // Śledzi @import w CSS (np. "tailwindcss"), żeby Knip widział użycie paczek.
    css: (text: string) => [...text.matchAll(/(?<=@)import[^;]+/g)].join("\n"),
  },
};

export default config;
