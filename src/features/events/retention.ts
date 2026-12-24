/**
 * Planowany koniec trzymania plików. To tylko przypomnienie dla organizatora:
 * nic nie kasuje się automatycznie.
 */
import { formatWarsawInput } from "@/lib/format/date";

/**
 * Ostatni dzień terminu (YYYY-MM-DD): tyle miesięcy po dacie wydarzenia,
 * a gdy w miesiącu nie ma takiego dnia, jego ostatni dzień.
 */
export function retentionEnd(eventDate: string, months: number): string {
  const [year, month, day] = eventDate.split("-").map(Number);
  const target = month - 1 + months;
  // Dzień 0 następnego miesiąca to ostatni dzień docelowego.
  const lastDay = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Termin, który już minął (według czasu polskiego), albo null. */
export function expiredRetention(
  event: { eventDate: string | null; retentionMonths: number },
  now = Date.now(),
): string | null {
  if (!event.eventDate) return null;
  const end = retentionEnd(event.eventDate, event.retentionMonths);
  return formatWarsawInput(now).slice(0, 10) > end ? end : null;
}
