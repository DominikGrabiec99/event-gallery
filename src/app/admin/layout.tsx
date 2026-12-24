import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/auth";

export const metadata: Metadata = {
  title: { default: "Panel wydarzeń", template: "%s · Panel wydarzeń" },
  robots: { index: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return (
    <div className="min-h-dvh bg-muted print:min-h-0 print:bg-transparent">
      <header className="border-b bg-background print:hidden">
        <div className="mx-auto flex h-16 max-w-5xl items-center px-4 sm:px-6">
          <Link
            href="/admin"
            className="inline-flex min-h-11 items-center font-display text-2xl"
          >
            Galeria · panel
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">
        {children}
      </main>
    </div>
  );
}
