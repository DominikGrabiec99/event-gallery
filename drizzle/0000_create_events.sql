CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`token` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`event_date` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`upload_closes_at` integer,
	`allow_download` integer DEFAULT true NOT NULL,
	`require_approval` integer DEFAULT false NOT NULL,
	`show_author` integer DEFAULT true NOT NULL,
	`guestbook_enabled` integer DEFAULT true NOT NULL,
	`max_video_seconds` integer DEFAULT 60 NOT NULL,
	`password_hash` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_token_unique` ON `events` (`token`);