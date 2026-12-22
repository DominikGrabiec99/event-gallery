import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Cache Components (i zależny od nich partialPrefetching) są celowo wyłączone:
// na runtime Workers powodują zawieszenie renderowania stron (ostrzeżenie
// Next.js o implementacji setTimeout()). Aplikacja i tak jest dynamiczna.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Udostępnia bindingi z wrangler.jsonc (lokalne D1 i R2) w `next dev`.
void initOpenNextCloudflareForDev();
