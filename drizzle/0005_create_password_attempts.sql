CREATE TABLE `password_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`network_hash` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `password_attempts_event_created_idx` ON `password_attempts` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `password_attempts_network_created_idx` ON `password_attempts` (`network_hash`,`created_at`);