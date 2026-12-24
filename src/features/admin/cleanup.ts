/**
 * Sprzątanie tego, co utknęło: porzucone wysyłki i wpisy-szkice. Kasujemy
 * tylko to, czego nikt nie widział i co nie dotarło w całości (albo zostało
 * zastąpione); reszta trafia do decyzji organizatora. Tryb `recover` (przed
 * usunięciem wydarzenia) niczego nie kasuje, za to ratuje także świeże.
 * Bez `getEnv()`, żeby dało się wywołać z crona (Faza 8).
 */
import {
  and,
  count,
  eq,
  exists,
  gt,
  inArray,
  lt,
  notExists,
  type SQL,
} from "drizzle-orm";
import { findArrivedUpload } from "@/features/upload/server";
import { attachmentsFor, publishDraftWish } from "@/features/wishes/server";
import type { Db } from "@/lib/db/client";
import { deleteContent } from "@/lib/db/queries/content";
import {
  media,
  wishes,
  type EventRecord,
  type MediaRecord,
} from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import { MODERATION_STATUSES } from "@/lib/validation/moderation";

/** Dłużej niż 30 dni, przez które telefon gościa może jeszcze dosłać plik. */
const STALE_MS = 45 * 24 * 60 * 60 * 1000;
/** Gość może jeszcze dosyłać załącznik do tak świeżego szkicu. */
const RECOVER_DRAFT_AGE_MS = 60 * 60 * 1000;
/** Plik to kilka wywołań R2 i D1, a żądanie ma ich ograniczoną liczbę. */
const FILES_PER_STEP = 20;
const WISHES_PER_STEP = 20;

export type CleanupStep = {
  done: boolean;
  /** Skasowane niedokończone wysyłki. */
  removed: number;
  /** Wpisy z dosłanym załącznikiem, które się opublikowały. */
  published: number;
  wishesToApproval: number;
  filesToApproval: number;
  /** Dokąd doszedł przegląd plików; następny krok zaczyna dalej. */
  after?: string;
};

type CleanupOptions = { recover?: boolean; after?: string; now?: number };

function leftoverConditions(
  db: Db,
  eventId: string,
  { recover, after, now = Date.now() }: CleanupOptions,
) {
  const cutoff = now - STALE_MS;
  const draftCutoff = recover ? now - RECOVER_DRAFT_AGE_MS : cutoff;
  const acceptedAttachment = db
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        eq(media.wishId, wishes.id),
        inArray(media.status, [...MODERATION_STATUSES]),
      ),
    );
  const draft = and(eq(wishes.eventId, eventId), eq(wishes.status, "draft"));
  return {
    files: and(
      eq(media.eventId, eventId),
      // `failed` (zastąpionych) nie ratujemy, więc ratunek ich nie przegląda.
      recover
        ? eq(media.status, "uploading")
        : and(
            inArray(media.status, ["uploading", "failed"]),
            lt(media.createdAt, cutoff),
          ),
      after ? gt(media.id, after) : undefined,
    )!,
    /** Załącznik dotarł, a publikacja wpisu nie. */
    unpublished: and(draft, exists(acceptedAttachment))!,
    abandoned: and(
      draft,
      notExists(acceptedAttachment),
      lt(wishes.createdAt, draftCutoff),
    )!,
  };
}

/** Ile niedokończonych wysyłek i wpisów czeka na posprzątanie. */
export async function countLeftovers(
  db: Db,
  eventId: string,
  now = Date.now(),
): Promise<{ files: number; wishes: number }> {
  const conditions = leftoverConditions(db, eventId, { now });
  const [files] = await db
    .select({ count: count() })
    .from(media)
    .where(conditions.files);
  return {
    files: files.count,
    wishes: await countWishes(db, conditions),
  };
}

async function countWishes(
  db: Db,
  { unpublished, abandoned }: { unpublished: SQL; abandoned: SQL },
): Promise<number> {
  let total = 0;
  for (const where of [unpublished, abandoned]) {
    const [row] = await db.select({ count: count() }).from(wishes).where(where);
    total += row.count;
  }
  return total;
}

/**
 * Plik, który dotarł w całości bez potwierdzenia, to może jedyna kopia na
 * serwerze: trafia do akceptacji. false = nie dotarł.
 */
async function rescueUpload(
  db: Db,
  storage: StorageAdapter,
  record: MediaRecord,
): Promise<boolean> {
  // `failed` to załącznik zastąpiony przez gościa innym.
  if (record.status !== "uploading") return false;
  const arrived = await findArrivedUpload(storage, record);
  if (!arrived) return false;
  const [wish] = record.wishId
    ? await db
        .select({ status: wishes.status })
        .from(wishes)
        .where(eq(wishes.id, record.wishId))
    : [];
  await db
    .update(media)
    .set({
      // Przy widocznym wpisie „oczekujący” załącznik widzieliby goście.
      status: wish?.status === "visible" ? "hidden" : "pending",
      thumbKey: arrived.thumbKey,
      publishedAt: record.createdAt,
    })
    .where(and(eq(media.id, record.id), eq(media.status, "uploading")));
  return true;
}

async function cleanupFiles(
  db: Db,
  storage: StorageAdapter,
  eventId: string,
  where: SQL,
  recover: boolean,
) {
  const records = await db
    .select()
    .from(media)
    .where(where)
    .orderBy(media.id)
    .limit(FILES_PER_STEP);
  const dead: MediaRecord[] = [];
  let filesToApproval = 0;
  for (const record of records) {
    if (!(await rescueUpload(db, storage, record))) {
      // Niekompletna świeża wysyłka może jeszcze trwać.
      if (!recover) dead.push(record);
    }
    // Załącznik liczy się razem ze swoim wpisem.
    else if (!record.wishId) filesToApproval++;
  }
  const deleted = await deleteContent(db, storage, {
    eventId,
    media: dead,
    // Niedokończonych wysyłek nie było na żadnej liście.
    bumpWhen: false,
  });
  if (!deleted) throw new Error("cleanup: nie udało się usunąć plików");
  return {
    removed: dead.length,
    filesToApproval,
    after: records.at(-1)?.id,
    more: records.length === FILES_PER_STEP,
  };
}

/** Wpisy, których załącznik dotarł: status wpisu idzie za załącznikiem. */
async function publishArrived(db: Db, event: EventRecord, where: SQL) {
  const drafts = await db
    .select()
    .from(wishes)
    .where(where)
    .limit(WISHES_PER_STEP);
  const attachments = await attachmentsFor(
    db,
    drafts.map((wish) => wish.id),
    [...MODERATION_STATUSES],
  );
  let published = 0;
  let wishesToApproval = 0;
  for (const wish of drafts) {
    const status = attachments.get(wish.id)?.status;
    if (status === "hidden") {
      await db
        .update(wishes)
        .set({ status: "hidden", publishedAt: wish.createdAt })
        .where(and(eq(wishes.id, wish.id), eq(wishes.status, "draft")));
      continue;
    }
    await publishDraftWish(db, event, wish.id, status);
    if (event.requireApproval || status === "pending") wishesToApproval++;
    else published++;
  }
  return { published, wishesToApproval };
}

export async function cleanupEventStep(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  options: CleanupOptions = {},
): Promise<CleanupStep> {
  const conditions = leftoverConditions(db, event.id, options);
  // Najpierw pliki: uratowany załącznik publikuje potem swój wpis.
  const { more, ...files } = await cleanupFiles(
    db,
    storage,
    event.id,
    conditions.files,
    options.recover ?? false,
  );
  const arrived = await publishArrived(db, event, conditions.unpublished);
  // Stare szkice bez załącznika: tekst gościa nie ginie, decyduje organizator.
  const abandoned = await db
    .update(wishes)
    .set({ status: "pending", publishedAt: wishes.createdAt })
    .where(
      and(
        eq(wishes.eventId, event.id),
        inArray(
          wishes.id,
          db
            .select({ id: wishes.id })
            .from(wishes)
            .where(conditions.abandoned)
            .limit(WISHES_PER_STEP),
        ),
      ),
    )
    .returning({ id: wishes.id });
  return {
    done: !more && (await countWishes(db, conditions)) === 0,
    ...files,
    published: arrived.published,
    wishesToApproval: arrived.wishesToApproval + abandoned.length,
  };
}
