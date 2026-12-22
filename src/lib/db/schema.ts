import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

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
  createdAt: integer("created_at").notNull().default(nowMs),
});

export type EventRecord = typeof events.$inferSelect;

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
    /** SHA-256(IP + id wydarzenia) — tylko do limitu wysyłek, bez przechowywania IP. */
    uploaderHash: text("uploader_hash").notNull(),
    takenAt: integer("taken_at"),
    createdAt: integer("created_at").notNull().default(nowMs),
    /**
     * Kiedy plik trafił do galerii (potwierdzenie wysyłki; w Fazie 5 także
     * akceptacja). Galeria sortuje i odświeża po tej dacie, a nie po rejestracji,
     * bo długi film zarejestrowany wcześniej kończy się później niż zdjęcie.
     */
    publishedAt: integer("published_at"),
  },
  (table) => [
    index("media_event_created_idx").on(table.eventId, table.createdAt),
    index("media_event_published_idx").on(table.eventId, table.publishedAt),
    index("media_guest_created_idx").on(table.guestId, table.createdAt),
    index("media_uploader_created_idx").on(table.uploaderHash, table.createdAt),
  ],
);

export type MediaRecord = typeof media.$inferSelect;
