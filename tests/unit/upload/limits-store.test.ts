import { describe, expect, it, vi } from "vitest";
import { createLimitsStore } from "@/features/upload/limits-store";
import type { GuestLimits } from "@/lib/validation/limits";

const initial: GuestLimits = {
  photoMb: 1,
  videoMb: 200,
  maxVideoSeconds: 60,
  wishMaxChars: 100,
};
const raised = { ...initial, photoMb: 5 };
/** Odmowa zdjęcia 2 MB. */
const tooBig = (limits: GuestLimits) => (limits.photoMb < 2 ? "za duże" : null);

function setup(fetchLimits = vi.fn(async () => raised)) {
  const store = createLimitsStore(initial, fetchLimits);
  const listener = vi.fn();
  store.subscribe(listener);
  return { store, fetchLimits, listener };
}

describe("createLimitsStore", () => {
  it("przed odmową pobiera świeże limity", async () => {
    const { store, listener } = setup();
    expect(await store.check(tooBig)).toBeNull();
    expect(store.get()).toEqual(raised);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("gdy obecne limity wystarczają, nie pyta serwera", async () => {
    const { store, fetchLimits } = setup();
    expect(await store.check(() => null)).toBeNull();
    expect(fetchLimits).not.toHaveBeenCalled();
  });

  it("błąd pobrania zostawia stare limity i odmowę", async () => {
    const { store, listener } = setup(
      vi.fn(async () => Promise.reject(new Error("sieć"))),
    );
    expect(await store.check(tooBig)).toBe("za duże");
    expect(store.get()).toBe(initial);
    expect(listener).not.toHaveBeenCalled();
  });

  it("równoległe wywołania dzielą żądanie, następne pytają od nowa", async () => {
    const { store, fetchLimits } = setup();
    await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
    expect(fetchLimits).toHaveBeenCalledOnce();
    await store.refresh();
    expect(fetchLimits).toHaveBeenCalledTimes(2);
  });
});
