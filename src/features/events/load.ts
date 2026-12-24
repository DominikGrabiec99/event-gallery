import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { getAppOrigin } from "@/lib/http/origin";
import { idSchema } from "@/lib/validation/common";
import { requireAdmin } from "@/features/admin/auth";
import { deletePath } from "@/features/admin/labels";
import { getEventById } from "./queries";
import { eventPath } from "./ref";

/**
 * Wydarzenie dla stron admina wraz z pełnym linkiem gościa; 404 gdy brak.
 * Usuwane wydarzenie ma tylko stronę usuwania (`allowDeleting`).
 */
export async function loadAdminEvent(
  id: string,
  { allowDeleting = false } = {},
): Promise<{ event: EventRecord; guestUrl: string }> {
  await requireAdmin();
  if (!idSchema.safeParse(id).success) notFound();
  const event = await getEventById(getDb(), id);
  if (!event) notFound();
  if (event.deletingAt !== null && !allowDeleting) redirect(deletePath(id));
  return { event, guestUrl: `${await getAppOrigin()}${eventPath(event)}` };
}
