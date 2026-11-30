CREATE TABLE `personal_commissions` (
	`source_message_id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`published_message_id` text,
	FOREIGN KEY (`source_message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`published_message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_commissions_task_id_unique` ON `personal_commissions` (`task_id`);
