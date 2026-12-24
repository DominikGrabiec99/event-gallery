import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { EventLimits } from "@/lib/validation/limits";

export const EVENT_TYPES = [
  "wedding",
  "birthday",
  "christening",
  "corporate",
  "other",
] as const;

export const EVENT_STATUSES = ["draft", "active", "closed"] as const;

const nowMs = sql`(unixepoch('subsec') * 1000)`;

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  /** Tylko kosmetyczny fragment linku; wydarzenie wyszukujemy po tokenie. */
  slug: text("slug").notNull(),
  token: text("token").notNull().unique(),
  name: text("name").notNull(),
  type: text("type", { enum: EVENT_TYPES }).notNull(),
  /** Data w formacie ISO (YYYY-MM-DD). */
  eventDate: text("event_date"),
  status: text("status", { enum: EVENT_STATUSES }).notNull().default("draft"),
  uploadClosesAt: integer("upload_closes_at"),
  allowDownload: integer("allow_download", { mode: "boolean" })
    .notNull()
    .default(true),
  requireApproval: integer("require_approval", { mode: "boolean" })
    .notNull()
    .default(false),
  showAuthor: integer("show_author", { mode: "boolean" })
    .notNull()
    .default(true),
  guestbookEnabled: integer("guestbook_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  maxVideoSeconds: integer("max_video_seconds").notNull().default(60),
  passwordHash: text("password_hash"),
  /**
   * JSON z limitami różnymi od domyślnych (null = domyślne); zwykły text,
   * czytany przez `parseEventLimits`, żeby zły zapis nie psuł odczytu.
   */
  limits: text("limits"),
  /**
   * Rośnie, gdy z list gości coś znika albo się zmienia (ukrycie, usunięcie,
   * edycja, podpisy autorów) — klient przeładowuje wtedy wczytany zakres.
   */
  contentRevision: integer("content_revision").notNull().default(0),
  /** Przez ile miesięcy po wydarzeniu organizator planuje trzymać pliki. */
  retentionMonths: integer("retention_months").notNull().default(6),
  /** E-mail albo telefon organizatora dla gości (strona o prywatności). */
  organizerContact: text("organizer_contact"),
  /**
   * Ustawione = trwa usuwanie całego wydarzenia: goście go nie widzą, a panel
   * pozwala tylko dokończyć usuwanie.
   */
  deletingAt: integer("deleting_at"),
  createdAt: integer("created_at").notNull().default(nowMs),
});

/**
 * Wydarzenie widziane przez aplikację: bez hasha hasła, który czytają tylko
 * `features/events/access.ts` i zapis hasła.
 */
export type EventRecord = Omit<
  typeof events.$inferSelect,
  "passwordHash" | "limits"
> & {
  hasPassword: boolean;
  limits: EventLimits;
};

/**
 * Id usuniętych wydarzeń (zapis w tej samej transakcji co usunięcie). Tylko
 * z tej listy cron kasuje obiekty, które dotarły po usunięciu, więc pusta albo
 * obca baza nie ruszy plików w buckecie.
 */
export const deletedEvents = sqliteTable("deleted_events", {
  eventId: text("event_id").primaryKey(),
  deletedAt: integer("deleted_at").notNull(),
});

/** Próby wpisania hasła wydarzenia (tylko do limitu; wpisy żyją najwyżej 1 h). */
export const passwordAttempts = sqliteTable(
  "password_attempts",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** HMAC-SHA256(sieć + id wydarzenia), `hashNetwork` — bez adresu IP. */
    networkHash: text("network_hash").notNull(),
    createdAt: integer("created_at").notNull().default(nowMs),
  },
  (table) => [
    index("password_attempts_event_created_idx").on(
      table.eventId,
      table.createdAt,
    ),
    index("password_attempts_network_created_idx").on(
      table.networkHash,
      table.createdAt,
    ),
  ],
);

export const WISH_STATUSES = ["draft", "pending", "visible", "hidden"] as const;

/**
 * Wpisy w księdze gości. Opcjonalny załącznik to rekord `media` z `wish_id`.
 * Wpis z załącznikiem powstaje jako `draft` i jest publikowany automatycznie
 * po potwierdzeniu wysyłki załącznika.
 */
export const wishes = sqliteTable(
  "wishes",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestId: text("guest_id").notNull(),
    guestName: text("guest_name").notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: WISH_STATUSES }).notNull().default("draft"),
    createdAt: integer("created_at").notNull().default(nowMs),
    updatedAt: integer("updated_at"),
    publishedAt: integer("published_at"),
  },
  (table) => [
    index("wishes_event_published_idx").on(table.eventId, table.publishedAt),
    index("wishes_guest_created_idx").on(table.guestId, table.createdAt),
  ],
);

export type WishRecord = typeof wishes.$inferSelect;

export const MEDIA_KINDS = ["photo", "video"] as const;
export const MEDIA_STATUSES = [
  "uploading",
  "pending",
  "visible",
  "hidden",
  "failed",
] as const;

export const media = sqliteTable(
  "media",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: MEDIA_KINDS }).notNull(),
    status: text("status", { enum: MEDIA_STATUSES })
      .notNull()
      .default("uploading"),
    originalKey: text("original_key").notNull(),
    /** null, gdy przeglądarka nie zrobiła miniatury (np. HEIC na Androidzie). */
    thumbKey: text("thumb_key"),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    durationS: real("duration_s"),
    /** Losowy identyfikator gościa z localStorage (bez logowania). */
    guestId: text("guest_id").notNull(),
    guestName: text("guest_name"),
    /** HMAC-SHA256(sieć + id wydarzenia) — tylko do limitu wysyłek, bez IP. */
    uploaderHash: text("uploader_hash").notNull(),
    createdAt: integer("created_at").notNull().default(nowMs),
    /**
     * Kiedy plik trafił do galerii (potwierdzenie wysyłki albo akceptacja). Galeria sortuje i odświeża po tej dacie, a nie po rejestracji,
     * bo długi film zarejestrowany wcześniej kończy się później niż zdjęcie.
     */
    publishedAt: integer("published_at"),
    /**
     * Identyfikator nadany plikowi przez przeglądarkę: ponowiona rejestracja
     * (po przeładowaniu, z drugiej karty) trafia w ten sam rekord.
     */
    clientUploadId: text("client_upload_id"),
    /** Załącznik wpisu w księdze gości — taki plik nie pokazuje się w galerii. */
    wishId: text("wish_id").references(() => wishes.id, {
      onDelete: "cascade",
    }),
  },
  (table) => [
    index("media_wish_idx").on(table.wishId),
    uniqueIndex("media_client_upload_idx").on(
      table.eventId,
      table.guestId,
      table.clientUploadId,
    ),
    index("media_event_created_idx").on(table.eventId, table.createdAt),
    index("media_event_published_idx").on(table.eventId, table.publishedAt),
    index("media_guest_created_idx").on(table.guestId, table.createdAt),
    index("media_uploader_created_idx").on(table.uploaderHash, table.createdAt),
  ],
);

export type MediaRecord = typeof media.$inferSelect;
