import Link from "next/link";
import { Button } from "@/components/ui/button";
import { moderationPath } from "@/features/admin/labels";
import { formatFileCount } from "@/lib/format/plural";
import type { LostFile } from "@/lib/validation/export";

/** Pliki, których nie da się pobrać: z nazwami, żeby znaleźć je w moderacji. */
export function LostFiles({
  eventId,
  files,
  disabled,
  onRetry,
}: {
  eventId: string;
  files: LostFile[];
  disabled: boolean;
  onRetry: () => void;
}) {
  return (
    <section
      aria-labelledby="lost-files"
      className="flex flex-col gap-2 rounded-xl border border-destructive bg-background p-4"
    >
      <h3 id="lost-files" className="font-semibold text-destructive">
        Nie da się pobrać: {formatFileCount(files.length)}
      </h3>
      <p className="text-sm text-muted-foreground">
        Tych plików nie ma w żadnej paczce. Sprawdź je w moderacji.
      </p>
      <ul className="flex flex-col gap-1 text-sm">
        {files.map((file) => (
          <li key={file.id} className="break-all">
            {file.name}
            {file.author && (
              <span className="text-muted-foreground"> — {file.author}</span>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={moderationPath(eventId, {})}>Przejdź do moderacji</Link>
        </Button>
        <Button variant="outline" disabled={disabled} onClick={onRetry}>
          Spróbuj pobrać je jeszcze raz
        </Button>
      </div>
    </section>
  );
}
