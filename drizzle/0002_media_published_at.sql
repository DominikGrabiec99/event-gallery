ALTER TABLE `media` ADD `published_at` integer;--> statement-breakpoint
CREATE INDEX `media_event_published_idx` ON `media` (`event_id`,`published_at`);--> statement-breakpoint
UPDATE `media` SET `published_at` = `created_at` WHERE `status` IN ('visible', 'pending', 'hidden');
