ALTER TABLE `media` ADD `client_upload_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `media_client_upload_idx` ON `media` (`event_id`,`guest_id`,`client_upload_id`);