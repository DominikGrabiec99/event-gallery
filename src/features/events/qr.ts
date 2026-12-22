import type { QRCodeRenderersOptions } from "qrcode";

/** Wspólne ustawienia kodu QR (podgląd SVG, PNG do pobrania, druk). */
export const QR_OPTIONS = {
  errorCorrectionLevel: "M",
  margin: 2,
  color: { dark: "#161616", light: "#ffffff" },
} satisfies QRCodeRenderersOptions;
