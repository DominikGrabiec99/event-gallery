import type {
  ModerationAction,
  ModerationStatus,
  ModerationType,
} from "@/lib/validation/moderation";

export const MODERATION_TYPE_LABELS: Record<ModerationType, string> = {
  media: "Zdjęcia i filmy",
  wishes: "Księga gości",
};

export const MODERATION_STATUS_LABELS: Record<ModerationStatus, string> = {
  pending: "Do akceptacji",
  visible: "Widoczne",
  hidden: "Ukryte",
};

export const DONE_LABELS: Record<ModerationAction, string> = {
  approve: "Zatwierdzono",
  hide: "Ukryto",
  show: "Przywrócono",
  delete: "Usunięto",
};

export function deletePath(eventId: string): string {
  return `/admin/events/${eventId}/delete`;
}

export function moderationPath(
  eventId: string,
  params: { type?: ModerationType; status?: ModerationStatus; cursor?: string },
): string {
  const search = new URLSearchParams(params);
  return `/admin/events/${eventId}/moderation${search.size ? `?${search}` : ""}`;
}
