CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'uploading' NOT NULL,
	`original_key` text NOT NULL,
	`thumb_key` text,
	`mime` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`duration_s` real,
	`guest_id` text NOT NULL,
	`guest_name` text,
	`uploader_hash` text NOT NULL,
	`taken_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_event_created_idx` ON `media` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `media_guest_created_idx` ON `media` (`guest_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `media_uploader_created_idx` ON `media` (`uploader_hash`,`created_at`);