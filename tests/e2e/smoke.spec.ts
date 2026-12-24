import { expect, test } from "@playwright/test";

test("strona główna wyświetla instrukcję dla gościa", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Galeria wydarzenia" }),
  ).toBeVisible();
  await expect(page.getByText(/zeskanuj kod QR/i)).toBeVisible();
});

test(
  "health check potwierdza działanie bazy i storage",
  { tag: "@api" },
  async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBe(true);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      storage: "local",
    });
  },
);
