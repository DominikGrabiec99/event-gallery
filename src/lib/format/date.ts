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

const dateTimeFormatter = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Warsaw",
});

/** „17 czerwca 2028 21:14” (czas polski; zapis zależy od wersji ICU). */
export function formatDateTime(timestampMs: number): string {
  return dateTimeFormatter.format(new Date(timestampMs));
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

/**
 * Kiedy napisano wpis w księdze do druku: sama godzina w dniu wydarzenia (czas
 * polski), w innym razie także data.
 */
export function formatWrittenAt(
  timestampMs: number,
  eventDate: string | null,
): string {
  return formatFileTimestamp(timestampMs).startsWith(`${eventDate}_`)
    ? formatTime(timestampMs)
    : formatDateTime(timestampMs);
}

/** Chwila jako wartość pola `datetime-local` w czasie polskim: „2028-06-17T21:14”. */
export function formatWarsawInput(timestampMs: number): string {
  return fileTimestampFormatter
    .format(new Date(timestampMs))
    .slice(0, 16)
    .replace(" ", "T");
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Przesunięcie czasu polskiego względem UTC w danej chwili (pełne sekundy). */
function warsawOffset(timestampMs: number): number {
  const local = fileTimestampFormatter.format(new Date(timestampMs));
  return Date.parse(`${local.replace(" ", "T")}Z`) - timestampMs;
}

/**
 * Wartość `datetime-local` rozumiana jako czas polski → unix ms. Godzina
 * powtórzona jesienią oznacza pierwsze wystąpienie, a pominięta wiosną
 * przesuwa się o godzinę do przodu.
 *
 * NaN dla wartości niepełnej albo spoza lat 2000–2100: przy wpisywaniu roku
 * przeglądarka podaje po drodze np. „0002-…”.
 */
export function parseWarsawInput(value: string): number {
  const year = Number(/^(\d{4})-/.exec(value)?.[1]);
  const wall = Date.parse(`${value}:00Z`);
  if (!(year >= 2000 && year <= 2100) || Number.isNaN(wall)) return NaN;
  const before = wall - warsawOffset(wall - DAY_MS);
  const after = wall - warsawOffset(wall + DAY_MS);
  const matching = [before, after].filter(
    (candidate) => formatWarsawInput(candidate) === value,
  );
  return matching.length ? Math.min(...matching) : before;
}
