"use server";

import { revalidatePath } from "next/cache";
import { getEventById } from "@/features/events/queries";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";
import {
  cleanupStepSchema,
  moderateMediaSchema,
  moderateWishSchema,
  type CleanupStepInput,
  type ModerateMediaInput,
  type ModerateWishInput,
} from "@/lib/validation/moderation";
import { requireAdmin } from "./auth";
import { cleanupEventStep, type CleanupStep } from "./cleanup";
import { moderateMedia, moderateWish, type ActionResult } from "./moderation";

const INVALID: ActionResult = { ok: false, message: "Nieprawidłowe dane." };

/** Błędy zwracamy, nie rzucamy — produkcja ukrywa treść rzuconych wyjątków. */
async function perform(
  run: () => Promise<ActionResult>,
): Promise<ActionResult> {
  try {
    const result = await run();
    revalidatePath("/admin", "layout");
    return result;
  } catch (error) {
    console.error("moderation failed", error);
    return {
      ok: false,
      message: "Nie udało się zapisać zmian. Spróbuj ponownie.",
    };
  }
}

export async function moderateMediaAction(
  input: ModerateMediaInput,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = moderateMediaSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  return perform(() => moderateMedia(getDb(), getStorage(), parsed.data));
}

export async function moderateWishAction(
  input: ModerateWishInput,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = moderateWishSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  return perform(() => moderateWish(getDb(), getStorage(), parsed.data));
}

/** Jedna porcja sprzątania niedokończonych wysyłek i wpisów. */
export async function cleanupEventStepAction(
  input: CleanupStepInput,
): Promise<ActionResult<CleanupStep>> {
  await requireAdmin();
  const failed = {
    ok: false as const,
    message: "Nie udało się posprzątać. Spróbuj ponownie.",
  };
  try {
    const { eventId, ...options } = cleanupStepSchema.parse(input);
    const event = await getEventById(getDb(), eventId);
    if (!event || event.deletingAt !== null) return failed;
    const step = await cleanupEventStep(getDb(), getStorage(), event, options);
    return { ok: true, ...step };
  } catch (error) {
    console.error("cleanupEventStep failed", error);
    return failed;
  }
}
