"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/features/admin/auth";
import { getDb } from "@/lib/db/client";
import { idSchema } from "@/lib/validation/common";
import {
  createEventSchema,
  eventSettingsSchema,
} from "@/lib/validation/events";
import { z } from "zod";
import {
  activateEvent,
  createEvent,
  rotateEventToken,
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
      "name" | "type" | "eventDate" | "uploadClosesAt" | "maxVideoSeconds",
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
