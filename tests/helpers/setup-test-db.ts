import { afterAll, beforeAll } from "vitest";
import { createTestDb } from "./db";

/** Baza na czas pliku testów; `ctx.db` jest dostępne od pierwszego testu. */
export function setupTestDb() {
  const ctx = {} as Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    Object.assign(ctx, await createTestDb());
  });
  afterAll(() => ctx.dispose());
  return ctx;
}
