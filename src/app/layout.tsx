import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/instrument-serif";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Galeria wydarzenia",
    template: "%s · Galeria wydarzenia",
  },
  description: "Zdjęcia, filmy i życzenia od gości w jednym miejscu.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Musi być zgodne z --color-bg w src/styles/tokens.css (metadata nie obsługuje zmiennych CSS).
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pl">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
