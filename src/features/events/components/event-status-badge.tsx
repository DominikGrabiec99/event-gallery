import { Badge } from "@/components/ui/badge";
import type { EventRecord } from "@/lib/db/schema";
import { EVENT_STATUS_LABELS } from "../labels";

const VARIANTS = {
  draft: "outline",
  active: "default",
  closed: "secondary",
} as const;

export function EventStatusBadge({
  status,
}: {
  status: EventRecord["status"];
}) {
  return (
    <Badge variant={VARIANTS[status]}>{EVENT_STATUS_LABELS[status]}</Badge>
  );
}
