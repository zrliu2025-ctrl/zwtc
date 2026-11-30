CREATE TABLE `delegated_actions` (
	`task_id` text NOT NULL,
	`action_key` text NOT NULL,
	`action` text NOT NULL,
	`fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`result` text,
	`processing_until` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`task_id`, `action_key`),
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `delegated_task_links` (
	`parent_task_id` text NOT NULL,
	`child_task_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`action_key` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`parent_task_id`, `child_task_id`),
	FOREIGN KEY (`parent_task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`child_task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `delegated_child_lookup` ON `delegated_task_links` (`child_task_id`);