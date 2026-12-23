/**
 * Jedyne źródło limitów dodawania i pobierania: domyślne, zakresy, walidacja
 * i zapis w `events.limits` (JSON z samymi różnicami; długość filmu ma własną
 * kolumnę).
 */
import { z } from "zod";

export const MB = 1024 * 1024;

export const LIMITS = {
  photoMb: { default: 30, min: 1, max: 100 },
  videoMb: { default: 200, min: 10, max: 500 },
  maxVideoSeconds: { default: 60, min: 5, max: 600 },
  uploadsPerGuestHour: { default: 300, min: 10, max: 2000 },
  /** Wyższy niż na gościa: goście na Wi-Fi sali mają zwykle jeden adres IP. */
  uploadsPerNetworkHour: { default: 3000, min: 100, max: 10000 },
  wishesPerGuestHour: { default: 30, min: 1, max: 200 },
  wishMaxChars: { default: 1000, min: 100, max: 2000 },
  sharePackFiles: { default: 15, min: 1, max: 50 },
  sharePackMb: { default: 300, min: 50, max: 500 },
  zipPackMb: { default: 2048, min: 100, max: 4000 },
} as const;

export type LimitName = keyof typeof LIMITS;
/** Limity trzymane w `events.limits`. */
type StoredLimitName = Exclude<LimitName, "maxVideoSeconds">;
export type EventLimits = Record<StoredLimitName, number>;
export type UploadLimits = Pick<EventLimits, "photoMb" | "videoMb"> & {
  maxVideoSeconds: number;
};
/** To, co o limitach wie otwarta karta gościa (bez limitów godzinowych). */
export type GuestLimits = UploadLimits & Pick<EventLimits, "wishMaxChars">;
export type DownloadLimits = Pick<
  EventLimits,
  "sharePackFiles" | "sharePackMb" | "zipPackMb"
>;

export const LIMIT_NAMES = Object.keys(LIMITS) as LimitName[];
const STORED_LIMIT_NAMES = LIMIT_NAMES.filter(
  (name): name is StoredLimitName => name !== "maxVideoSeconds",
);

/** Liczba całkowita z zakresu pola. */
function inRange(schema: z.ZodNumber, name: LimitName) {
  const { min, max } = LIMITS[name];
  const message = `Podaj liczbę całkowitą od ${min} do ${max}.`;
  return schema.int(message).min(min, message).max(max, message);
}

/** Pola formularza ustawień (wartości przychodzą jako tekst). */
export const limitFields = Object.fromEntries(
  LIMIT_NAMES.map((name) => [
    name,
    inRange(z.coerce.number("Podaj liczbę."), name),
  ]),
) as Record<LimitName, z.ZodCoercedNumber>;

/** Zapisany JSON → komplet limitów; każde złe pole dostaje wartość domyślną. */
export function parseEventLimits(raw: string | null): EventLimits {
  let data: unknown = null;
  try {
    data = JSON.parse(raw ?? "null");
  } catch {
    // Uszkodzony zapis nie może zablokować odczytu wydarzenia.
  }
  const stored = z.record(z.string(), z.unknown()).safeParse(data).data ?? {};
  return Object.fromEntries(
    STORED_LIMIT_NAMES.map((name) => [
      name,
      inRange(z.number(), name).safeParse(stored[name]).data ??
        LIMITS[name].default,
    ]),
  ) as EventLimits;
}

/** Tylko wartości różne od domyślnych; null = wszystko domyślne. */
export function serializeEventLimits(limits: EventLimits): string | null {
  const changed = STORED_LIMIT_NAMES.filter(
    (name) => limits[name] !== LIMITS[name].default,
  );
  return changed.length
    ? JSON.stringify(
        Object.fromEntries(changed.map((name) => [name, limits[name]])),
      )
    : null;
}

/** Rozdziela dane formularza na limity z `events.limits` i resztę ustawień. */
export function splitLimits<T extends EventLimits>(input: T) {
  const rest: Partial<T> = { ...input };
  for (const name of STORED_LIMIT_NAMES) delete rest[name];
  return {
    limits: input as EventLimits,
    rest: rest as Omit<T, keyof T & StoredLimitName>,
  };
}

export function uploadLimits(event: {
  limits: EventLimits;
  maxVideoSeconds: number;
}): UploadLimits {
  const { photoMb, videoMb } = event.limits;
  return { photoMb, videoMb, maxVideoSeconds: event.maxVideoSeconds };
}

export function guestLimits(event: {
  limits: EventLimits;
  maxVideoSeconds: number;
}): GuestLimits {
  return {
    ...uploadLimits(event),
    wishMaxChars: event.limits.wishMaxChars,
  };
}

export function downloadLimits(event: { limits: EventLimits }): DownloadLimits {
  const { sharePackFiles, sharePackMb, zipPackMb } = event.limits;
  return { sharePackFiles, sharePackMb, zipPackMb };
}

/** Opis limitów plików dla gościa. */
export function describeUploadLimits({
  photoMb,
  videoMb,
  maxVideoSeconds,
}: UploadLimits): string {
  return `zdjęcia do ${photoMb} MB, filmy do ${maxVideoSeconds} s i ${videoMb} MB`;
}
