CREATE TABLE `wishes` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`guest_id` text NOT NULL,
	`guest_name` text NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer,
	`published_at` integer,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `wishes_event_published_idx` ON `wishes` (`event_id`,`published_at`);--> statement-breakpoint
CREATE INDEX `wishes_guest_created_idx` ON `wishes` (`guest_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `media` ADD `wish_id` text REFERENCES wishes(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `media_wish_idx` ON `media` (`wish_id`);