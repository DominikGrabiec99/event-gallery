import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatEventDate } from "@/lib/format/date";
import { deletePath } from "../labels";

/** Minął planowany czas trzymania plików: pobrać, potem usunąć. */
export function RetentionReminder({
  eventId,
  end,
}: {
  eventId: string;
  /** Ostatni dzień terminu (YYYY-MM-DD). */
  end: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-destructive bg-background p-4">
      <p className="text-sm font-medium">
        Planowany czas trzymania plików minął ({formatEventDate(end)}). Pobierz
        je, a potem usuń wydarzenie.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button asChild>
          <Link href={`/admin/events/${eventId}/export`}>
            <Download aria-hidden />
            Eksport
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={deletePath(eventId)}>
            <Trash2 aria-hidden />
            Usuń wydarzenie
          </Link>
        </Button>
      </div>
    </div>
  );
}
