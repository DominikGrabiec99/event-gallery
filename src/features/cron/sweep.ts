/**
 * Nocne sprzątanie. Działa bez człowieka, więc robi tylko to:
 * 1. niedokończoną wysyłkę starszą niż 45 dni, która dotarła w całości,
 *    przenosi do akceptacji,
 * 2. taką, która nie dotarła (albo jest ucięta), usuwa,
 * 3. usuwa obiekty wydarzeń z listy `deleted_events` (spóźnione wysyłki),
 * 4. usuwa próby hasła starsze niż godzina.
 * Niczego innego nie rusza: przyjętych i zastąpionych plików, wpisów, wydarzeń
 * w trakcie usuwania ani kluczy spoza `events/<id>/` z bazy. Przy `CRON_MODE`
 * innym niż `delete` tylko liczy.
 *
 * Bez `next/*` i `getEnv()`: wywołuje to `scheduled` w `src/worker.ts`.
 */
import {
  and,
  eq,
  exists,
  getTableColumns,
  isNull,
  lt,
  notExists,
} from "drizzle-orm";
import {
  countExpiredAttempts,
  deleteExpiredAttempts,
} from "@/features/events/attempts";
import { findArrivedUpload } from "@/features/upload/arrived";
import { rescueUpload, STALE_UPLOAD_MS } from "@/features/upload/rescue";
import { readCronMode, type CronMode } from "@/lib/cloudflare/config";
import { createDb, type Db } from "@/lib/db/create";
import {
  deletedEvents,
  events,
  media,
  type MediaRecord,
} from "@/lib/db/schema";
import { createStorage } from "@/lib/storage/factory";
import { eventPrefix, mediaObjectKeys } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Po usunięciu wydarzenia czekamy, aż wygasną adresy wysyłki. */
const DELETED_GRACE_MS = DAY_MS;
/** Tyle id zostaje na liście; potem, przy pustym prefiksie, znika. */
const DELETED_KEPT_MS = 7 * DAY_MS;
/** Limity jednego przebiegu; reszta czeka do następnej nocy. */
const UPLOADS_PER_RUN = 50;
const EVENTS_PER_RUN = 20;
const OBJECTS_PER_RUN = 1000;

export type SweepSummary = {
  mode: CronMode;
  /** W trybie `report` liczby mówią, co zostałoby zrobione. */
  rescued: number;
  removed: number;
  objects: number;
  attempts: number;
  errors: number;
};

type Run = {
  db: Db;
  storage: StorageAdapter;
  now: number;
  summary: SweepSummary;
};

/** Błąd jednej pozycji nie zatrzymuje pozostałych. */
async function attempt(run: Run, label: string, work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    run.summary.errors++;
    console.error(`cron: błąd (${label})`, error);
  }
}

/**
 * Warunki powtórzone w samym DELETE: potwierdzenie (`complete`) albo start
 * usuwania wydarzenia po naszym odczycie wygrywa z cronem.
 */
function abandoned(db: Db, cutoff: number) {
  return and(
    eq(media.status, "uploading"),
    lt(media.createdAt, cutoff),
    exists(
      db
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, media.eventId), isNull(events.deletingAt))),
    ),
  );
}

async function removeUpload(run: Run, record: MediaRecord, cutoff: number) {
  const { db, storage, summary } = run;
  // Najpierw rekord: obiekty kasujemy tylko, gdy to my go usunęliśmy.
  const [removed] = await db
    .delete(media)
    .where(and(eq(media.id, record.id), abandoned(db, cutoff)))
    .returning();
  if (!removed) return;
  summary.removed++;
  const prefix = eventPrefix(removed.eventId);
  await storage.delete(
    mediaObjectKeys(removed).filter((key) => key.startsWith(prefix)),
  );
}

async function sweepUploads(run: Run) {
  const { db, storage, summary, now } = run;
  const cutoff = now - STALE_UPLOAD_MS;
  const records = await db
    .select(getTableColumns(media))
    .from(media)
    .where(abandoned(db, cutoff))
    .orderBy(media.createdAt, media.id)
    .limit(UPLOADS_PER_RUN);
  for (const record of records) {
    await attempt(run, `plik ${record.id}`, async () => {
      if (summary.mode === "report") {
        const arrived = await findArrivedUpload(storage, record);
        summary[arrived ? "rescued" : "removed"]++;
      } else if (await rescueUpload(db, storage, record)) {
        summary.rescued++;
      } else {
        await removeUpload(run, record, cutoff);
      }
    });
  }
}

async function sweepDeletedEvents(run: Run) {
  const { db, storage, summary, now } = run;
  const rows = await db
    .select()
    .from(deletedEvents)
    .where(
      and(
        lt(deletedEvents.deletedAt, now - DELETED_GRACE_MS),
        notExists(
          db
            .select({ id: events.id })
            .from(events)
            .where(eq(events.id, deletedEvents.eventId)),
        ),
      ),
    )
    .orderBy(deletedEvents.deletedAt)
    .limit(EVENTS_PER_RUN);
  let budget = OBJECTS_PER_RUN;
  for (const row of rows) {
    if (budget <= 0) break;
    await attempt(run, `wydarzenie ${row.eventId}`, async () => {
      const keys = await storage.listKeys(eventPrefix(row.eventId), budget);
      budget -= keys.length;
      if (summary.mode === "delete") {
        if (keys.length > 0) await storage.delete(keys);
        else if (row.deletedAt < now - DELETED_KEPT_MS) {
          await db
            .delete(deletedEvents)
            .where(eq(deletedEvents.eventId, row.eventId));
        }
      }
      summary.objects += keys.length;
    });
  }
}

async function sweepAttempts({ db, summary, now }: Run) {
  summary.attempts =
    summary.mode === "delete"
      ? await deleteExpiredAttempts(db, now)
      : await countExpiredAttempts(db, now);
}

/** Jeden przebieg. Błędna konfiguracja storage rzuca, zanim cokolwiek ruszymy. */
export async function runSweep(
  env: CloudflareEnv,
  now = Date.now(),
): Promise<SweepSummary> {
  const run: Run = {
    db: createDb(env.DB),
    storage: createStorage(env),
    now,
    summary: {
      mode: readCronMode(env),
      rescued: 0,
      removed: 0,
      objects: 0,
      attempts: 0,
      errors: 0,
    },
  };
  await attempt(run, "wysyłki", () => sweepUploads(run));
  await attempt(run, "usunięte wydarzenia", () => sweepDeletedEvents(run));
  await attempt(run, "próby hasła", () => sweepAttempts(run));
  return run.summary;
}
