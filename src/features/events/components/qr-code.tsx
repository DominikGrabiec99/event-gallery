import QRCode from "qrcode";
import { cn } from "@/lib/utils/cn";
import { QR_OPTIONS } from "../qr";

/** Kod QR renderowany po stronie serwera jako SVG (ostry w podglądzie i w druku). */
export async function QrCode({
  url,
  className,
}: {
  url: string;
  className?: string;
}) {
  const svg = await QRCode.toString(url, { ...QR_OPTIONS, type: "svg" });
  return (
    <div
      role="img"
      aria-label={`Kod QR prowadzący do ${url}`}
      className={cn("[&>svg]:block [&>svg]:size-full", className)}
      // SVG generuje biblioteka qrcode z naszego własnego URL-a — brak danych od użytkownika.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
