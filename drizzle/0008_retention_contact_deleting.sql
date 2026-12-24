ALTER TABLE `events` ADD `retention_months` integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `organizer_contact` text;--> statement-breakpoint
ALTER TABLE `events` ADD `deleting_at` integer;--> statement-breakpoint
ALTER TABLE `media` DROP COLUMN `taken_at`;