import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
