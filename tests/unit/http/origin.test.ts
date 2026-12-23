import { describe, expect, it } from "vitest";
import { isLocalUrl } from "@/lib/http/origin";

describe("isLocalUrl", () => {
  it.each([
    "http://localhost:3000/e/x",
    "http://127.0.0.1/",
    "http://192.168.1.10:3000/",
    "http://10.0.0.5/",
    "http://172.20.1.1/",
    "http://[::1]:3000/",
    "http://laptop.local/",
    "http://169.254.10.1/",
    "http://moj-komputer:3000/",
  ])("lokalny: %s", (url) => {
    expect(isLocalUrl(url)).toBe(true);
  });

  it.each([
    "https://galeria.example.com/",
    "https://event-gallery.konto.workers.dev/",
    "https://172.217.1.1/",
    "https://localny.pl/",
    "https://10.urodziny.pl/",
    "https://192.168.example.com/",
    "https://localhost.example.com/",
    "https://127.impreza.pl/",
  ])("publiczny: %s", (url) => {
    expect(isLocalUrl(url)).toBe(false);
  });
});
