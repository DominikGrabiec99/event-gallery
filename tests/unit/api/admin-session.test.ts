import { afterEach, describe, expect, it, vi } from "vitest";
import {
  actionFailure,
  isAdminSessionExpired,
} from "@/features/admin/session-check";
import { fetchFile } from "@/features/download/fetch-file";
import {
  ADMIN_SESSION_MESSAGE,
  AdminSessionError,
} from "@/lib/api/admin-session";
import { apiFetch } from "@/lib/api/client";
import { apiError } from "@/lib/api/errors";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stubFetch = (respond: () => Response) => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    void url;
    void init;
    return respond();
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

/** Tak przeglądarka pokazuje przekierowanie przy `redirect: "manual"`. */
const opaqueRedirect = () =>
  Object.defineProperties(new Response(null), {
    type: { value: "opaqueredirect" },
    status: { value: 0 },
    ok: { value: false },
  });

const EXPIRED = [
  ["przekierowanie na logowanie", opaqueRedirect],
  ["401", () => new Response("Unauthorized", { status: 401 })],
  ["404 bez kodu", () => new Response("Not Found", { status: 404 })],
  ["404 z pustą treścią", () => new Response(null, { status: 404 })],
] as const;

const api = (url = "/api/admin/events/x/export/files") =>
  apiFetch(url, { fallbackMessage: "Nie wyszło." });

const file = (url: string) =>
  fetchFile(url, {
    signal: new AbortController().signal,
    read: (response) => response.text(),
    wait: async () => {},
  });

describe.each(EXPIRED)("wygasła sesja: %s", (_name, respond) => {
  it("apiFetch i fetchFile rzucają AdminSessionError, bez ponawiania", async () => {
    const fetch = stubFetch(respond);
    await expect(api()).rejects.toBeInstanceOf(AdminSessionError);
    await expect(file("/api/admin/x")).rejects.toBeInstanceOf(
      AdminSessionError,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [, init] of fetch.mock.calls) {
      expect(init.redirect).toBe("manual");
    }
  });
});

describe("to nie jest wygasła sesja", () => {
  it("nasze 404 z kodem błędu", async () => {
    stubFetch(() => apiError(404, "EVENT_NOT_FOUND", "Nie ma wydarzenia."));
    await expect(api()).rejects.toMatchObject({
      name: "ApiClientError",
      message: "Nie ma wydarzenia.",
      code: "EVENT_NOT_FOUND",
    });
  });

  it("poza API panelu przekierowania działają jak zwykle", async () => {
    const fetch = stubFetch(() => new Response(null, { status: 404 }));
    await expect(api("/api/e/token/media")).rejects.toMatchObject({
      name: "ApiClientError",
    });
    await expect(file("https://r2.example/plik")).rejects.toMatchObject({
      status: 404,
    });
    for (const [, init] of fetch.mock.calls) {
      expect(init.redirect).toBeUndefined();
    }
  });

  it("brak sieci i błąd serwera", async () => {
    stubFetch(() => {
      throw new TypeError("offline");
    });
    await expect(api()).rejects.toMatchObject({ status: 0 });
    expect(await isAdminSessionExpired()).toBe(false);
    stubFetch(() => new Response(null, { status: 500 }));
    expect(await isAdminSessionExpired()).toBe(false);
  });
});

describe("po wyjątku z Server Action", () => {
  it("rozróżnia sesję od internetu", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = stubFetch(opaqueRedirect);
    expect(await actionFailure(new Error("x"), "Brak sieci.")).toBe(
      ADMIN_SESSION_MESSAGE,
    );
    expect(fetch.mock.calls[0][0]).toBe("/api/admin/session");

    stubFetch(() => new Response(null, { status: 204 }));
    expect(await actionFailure(new Error("x"), "Brak sieci.")).toBe(
      "Brak sieci.",
    );
  });

  it("przekierowanie z akcji leci dalej", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/admin;307;",
    });
    await expect(actionFailure(redirect, "x")).rejects.toBe(redirect);
  });
});
