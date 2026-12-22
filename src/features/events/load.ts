import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import { getAppOrigin } from "@/lib/http/origin";
import { eventIdSchema } from "@/lib/validation/events";
import { requireAdmin } from "@/features/admin/auth";
import { getEventById } from "./queries";
import { eventPath } from "./ref";

/** Wydarzenie dla stron admina wraz z pełnym linkiem gościa; 404 gdy brak. */
export async function loadAdminEvent(
  id: string,
): Promise<{ event: EventRecord; guestUrl: string }> {
  await requireAdmin();
  if (!eventIdSchema.safeParse(id).success) notFound();
  const event = await getEventById(getDb(), id);
  if (!event) notFound();
  return { event, guestUrl: `${await getAppOrigin()}${eventPath(event)}` };
}
