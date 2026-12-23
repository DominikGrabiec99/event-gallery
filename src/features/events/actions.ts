"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/features/admin/auth";
import { getDb } from "@/lib/db/client";
import { idSchema } from "@/lib/validation/common";
import type { LimitName } from "@/lib/validation/limits";
import {
  createEventSchema,
  eventSettingsSchema,
} from "@/lib/validation/events";
import { setPasswordSchema } from "@/lib/validation/password";
import type { ActionResult } from "@/features/admin/moderation";
import { hashPassword } from "./password";
import { z } from "zod";
import {
  activateEvent,
  createEvent,
  rotateEventToken,
  setEventPassword,
  updateEventSettings,
} from "./queries";

export type CreateEventState = {
  fieldErrors?: Partial<Record<"name" | "type" | "eventDate", string[]>>;
  formError?: string;
};

export async function createEventAction(
  _prev: CreateEventState,
  formData: FormData,
): Promise<CreateEventState> {
  await requireAdmin();
  const parsed = createEventSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }

  let eventId: string;
  try {
    eventId = (await createEvent(getDb(), parsed.data)).id;
  } catch (error) {
    console.error("createEvent failed", error);
    return { formError: "Nie udało się zapisać wydarzenia. Spróbuj ponownie." };
  }

  revalidatePath("/admin");
  redirect(`/admin/events/${eventId}/share`);
}

async function updateEvent(
  formData: FormData,
  update: (id: string) => Promise<void>,
): Promise<void> {
  await requireAdmin();
  const id = idSchema.parse(formData.get("id"));
  await update(id);
  revalidatePath("/admin", "layout");
}

export async function rotateTokenAction(formData: FormData): Promise<void> {
  await updateEvent(formData, (id) => rotateEventToken(getDb(), id));
}

export async function activateEventAction(formData: FormData): Promise<void> {
  await updateEvent(formData, (id) => activateEvent(getDb(), id));
}

export type SettingsState = {
  fieldErrors?: Partial<
    Record<
      "name" | "type" | "eventDate" | "uploadClosesAt" | LimitName,
      string[]
    >
  >;
  formError?: string;
  saved?: boolean;
};

export async function updateSettingsAction(
  formData: FormData,
): Promise<SettingsState> {
  await requireAdmin();
  const parsed = eventSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  try {
    await updateEventSettings(getDb(), parsed.data);
  } catch (error) {
    console.error("updateEventSettings failed", error);
    return { formError: "Nie udało się zapisać ustawień. Spróbuj ponownie." };
  }
  revalidatePath("/admin", "layout");
  return { saved: true };
}

export type PasswordState = {
  fieldErrors?: { password?: string[] };
  formError?: string;
  saved?: boolean;
};

const EVENT_GONE = "To wydarzenie już nie istnieje.";

/** Zapis hasła albo jego usunięcie (null). Błędów nie logujemy z danymi: zawierają skrót. */
async function storePassword(
  id: string,
  password: string | null,
): Promise<ActionResult> {
  try {
    const found = await setEventPassword(
      getDb(),
      id,
      password === null ? null : await hashPassword(password),
    );
    if (!found) return { ok: false, message: EVENT_GONE };
  } catch {
    console.error("setEventPassword failed");
    return {
      ok: false,
      message: "Nie udało się zapisać hasła. Spróbuj ponownie.",
    };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/**
 * Przyjmuje wyłącznie FormData: `next dev` wypisuje argumenty akcji w konsoli,
 * a FormData w tym wydruku nie pokazuje pól.
 */
export async function setPasswordAction(
  formData: FormData,
): Promise<PasswordState> {
  await requireAdmin();
  const parsed = setPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  const result = await storePassword(parsed.data.id, parsed.data.password);
  return result.ok ? { saved: true } : { formError: result.message };
}

export async function removePasswordAction(
  eventId: string,
): Promise<ActionResult> {
  await requireAdmin();
  return storePassword(idSchema.parse(eventId), null);
}
