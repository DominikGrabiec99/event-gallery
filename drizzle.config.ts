import { defineConfig } from "drizzle-kit";

// Pierwsze tabele (events) powstają w Fazie 1.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
});
