import { describe, expect, it, vi } from "vitest";
import * as adminActions from "@/features/admin/actions";
import * as eventActions from "@/features/events/actions";

const { requireAdmin, getDb } = vi.hoisted(() => ({
  requireAdmin: vi.fn(async () => {
    throw new Error("brak dostępu");
  }),
  getDb: vi.fn(),
}));
vi.mock("@/features/admin/auth", () => ({ requireAdmin }));
vi.mock("@/lib/db/client", () => ({ getDb }));

// Wszystkie eksporty, więc nowa akcja też trafi do testu.
const actions = Object.entries({ ...adminActions, ...eventActions }) as [
  string,
  (...args: unknown[]) => Promise<unknown>,
][];

describe("Server Actions panelu", () => {
  it("obejmują moderację i ustawienia", () => {
    expect(actions.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        "moderateMediaAction",
        "moderateWishAction",
        "updateSettingsAction",
      ]),
    );
  });

  it.each(actions)("%s zaczyna od requireAdmin()", async (_name, action) => {
    requireAdmin.mockClear();
    await expect(action({}, new FormData())).rejects.toThrow("brak dostępu");
    expect(requireAdmin).toHaveBeenCalledOnce();
    expect(getDb).not.toHaveBeenCalled();
  });
});
