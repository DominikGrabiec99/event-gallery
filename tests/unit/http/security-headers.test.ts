import { describe, expect, it } from "vitest";
import {
  securityHeaders,
  withSecurityHeaders,
} from "@/lib/http/security-headers";
import { LOCAL_ENV, PRODUCTION_ENV } from "../../helpers/env";

const R2 = PRODUCTION_ENV.R2_S3_ENDPOINT;

function directives(env: object) {
  return Object.fromEntries(
    securityHeaders(env)
      ["content-security-policy"].split("; ")
      .map((part) => {
        const [name, ...values] = part.split(" ");
        return [name, values.join(" ")];
      }),
  );
}

describe("securityHeaders", () => {
  it("produkcja: pliki tylko od nas i z R2, HSTS", () => {
    expect(directives(PRODUCTION_ENV)).toEqual({
      "default-src": "'self'",
      "script-src": "'self' 'unsafe-inline'",
      "style-src": "'self' 'unsafe-inline'",
      "img-src": `'self' blob: data: ${R2}`,
      "media-src": `'self' blob: ${R2}`,
      "connect-src": `'self' ${R2}`,
      "frame-src": R2,
      "object-src": "'none'",
      "base-uri": "'self'",
      "form-action": "'self'",
      "frame-ancestors": "'none'",
    });
    expect(securityHeaders(PRODUCTION_ENV)).toMatchObject({
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "strict-transport-security": "max-age=31536000",
    });
  });

  it.each([LOCAL_ENV, {}, { ...PRODUCTION_ENV, R2_S3_ENDPOINT: "zly" }])(
    "bez R2 w konfiguracji nie dopuszcza obcych adresów",
    (env) => {
      expect(directives(env)).toMatchObject({
        "connect-src": "'self'",
        "frame-src": "'none'",
      });
    },
  );

  it("HSTS tylko w produkcji", () => {
    expect(securityHeaders(LOCAL_ENV)).not.toHaveProperty(
      "strict-transport-security",
    );
  });

  it("zachowuje status, nagłówki i strumień odpowiedzi", async () => {
    let push!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = controller;
      },
    });
    const secured = withSecurityHeaders(
      new Response(body, { status: 404, headers: { "x-own": "1" } }),
      LOCAL_ENV,
    );
    expect(secured.status).toBe(404);
    expect(secured.headers.get("x-own")).toBe("1");
    expect(secured.headers.get("x-content-type-options")).toBe("nosniff");
    // Pierwszy fragment dochodzi, zanim strumień się skończy.
    const reader = secured.body!.getReader();
    push.enqueue(new Uint8Array([1]));
    expect((await reader.read()).value).toEqual(new Uint8Array([1]));
    push.close();
    expect((await reader.read()).done).toBe(true);
  });
});
