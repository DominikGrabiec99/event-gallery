import { z } from "zod";
import { idListSchema, idSchema } from "./common";
import { cursorSchema } from "./feed";

const MODERATION_ACTIONS = ["approve", "hide", "show", "delete"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const MODERATION_STATUSES = ["pending", "visible", "hidden"] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const MODERATION_TYPES = ["media", "wishes"] as const;
export type ModerationType = (typeof MODERATION_TYPES)[number];

const action = z.enum(MODERATION_ACTIONS);

export const moderateMediaSchema = z.object({
  eventId: idSchema,
  mediaIds: idListSchema,
  action,
});
export type ModerateMediaInput = z.infer<typeof moderateMediaSchema>;

export const moderateWishSchema = z.object({
  eventId: idSchema,
  wishId: idSchema,
  action,
});
export type ModerateWishInput = z.infer<typeof moderateWishSchema>;

/** Parametry adresu strony moderacji; błędne wartości są pomijane. */
export const moderationSearchSchema = z.object({
  type: z.enum(MODERATION_TYPES).optional().catch(undefined),
  status: z.enum(MODERATION_STATUSES).optional().catch(undefined),
  cursor: cursorSchema.optional().catch(undefined),
});

/** Krok sprzątania; `recover` = ratunek przed usunięciem wydarzenia. */
export const cleanupStepSchema = z.object({
  eventId: idSchema,
  recover: z.boolean(),
  after: idSchema.optional(),
});

export type CleanupStepInput = z.infer<typeof cleanupStepSchema>;
