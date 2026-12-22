const dateFormatter = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** „2028-06-17” → „17 czerwca 2028”. */
export function formatEventDate(isoDate: string): string {
  return dateFormatter.format(new Date(`${isoDate}T00:00:00Z`));
}

const timeFormatter = new Intl.DateTimeFormat("pl-PL", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Warsaw",
});

/** Godzina dodania pliku, np. „21:14” (czas polski). */
export function formatTime(timestampMs: number): string {
  return timeFormatter.format(new Date(timestampMs));
}

/** Długość filmu, np. 42.3 → „0:42”. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// „sv-SE” daje zapis „2028-06-17 21:14:05”.
const fileTimestampFormatter = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Europe/Warsaw",
});

/** Znacznik czasu do nazw plików, np. „2028-06-17_21-14-05” (czas polski). */
export function formatFileTimestamp(timestampMs: number): string {
  return fileTimestampFormatter
    .format(new Date(timestampMs))
    .replace(" ", "_")
    .replaceAll(":", "-");
}
