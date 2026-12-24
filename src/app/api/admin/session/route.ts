import { requireAdmin } from "@/features/admin/auth";

/** Czy sesja panelu jest ważna (po błędzie Server Action i przed eksportem). */
export async function GET() {
  await requireAdmin();
  return new Response(null, {
    status: 204,
    headers: { "cache-control": "no-store" },
  });
}
