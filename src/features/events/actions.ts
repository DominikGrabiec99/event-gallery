"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/features/admin/auth";
import { getStorage } from "@/lib/storage";
import { getDb } from "@/lib/db/client";
import { idSchema } from "@/lib/validation/common";
import type { LimitName } from "@/lib/validation/limits";
import {
  createEventSchema,
  deleteEventSchema,
  eventSettingsSchema,
  type DeleteEventInput,
} from "@/lib/validation/events";
import { setPasswordSchema } from "@/lib/validation/password";
import type { ActionResult } from "@/features/admin/moderation";
import { purgeEventStep, startEventDeletion, type PurgeStep } from "./delete";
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
      | "name"
      | "type"
      | "eventDate"
      | "uploadClosesAt"
      | "retentionMonths"
      | "organizerContact"
      | LimitName,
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

/** Pierwszy krok usuwania wydarzenia: od tej chwili goście go nie widzą. */
export async function startEventDeletionAction(
  input: DeleteEventInput,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = deleteEventSchema.safeParse(input);
  const failed = {
    ok: false as const,
    message: "Nazwa się nie zgadza albo wydarzenie już nie istnieje.",
  };
  if (!parsed.success) return failed;
  try {
    if (!(await startEventDeletion(getDb(), parsed.data))) return failed;
  } catch (error) {
    console.error("startEventDeletion failed", error);
    return {
      ok: false,
      message: "Nie udało się rozpocząć usuwania. Spróbuj ponownie.",
    };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/**
 * Jedna porcja usuwania. Bez `revalidatePath`: po ostatniej strona usuwanego
 * wydarzenia zamieniłaby się w 404, zanim klient przejdzie na listę.
 */
export async function purgeEventStepAction(
  eventId: string,
): Promise<ActionResult<PurgeStep>> {
  await requireAdmin();
  const failed = {
    ok: false as const,
    message: "Nie udało się usunąć wszystkiego. Dokończ usuwanie.",
  };
  try {
    const step = await purgeEventStep(
      getDb(),
      getStorage(),
      idSchema.parse(eventId),
    );
    return step ? { ok: true, ...step } : failed;
  } catch (error) {
    console.error("purgeEventStep failed", error);
    return failed;
  }
}
