CREATE TABLE `secretary_followups` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`source_message` text,
	`title` text NOT NULL,
	`assignee` text NOT NULL,
	`due_at` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	FOREIGN KEY (`id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `principals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_message`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `secretary_due` ON `secretary_followups` (`status`,`due_at`);--> statement-breakpoint
CREATE TABLE `secretary_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`preference` text DEFAULT '' NOT NULL,
	`brief_workspace` text,
	`brief_time` text,
	`last_brief` text,
	FOREIGN KEY (`user_id`) REFERENCES `principals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brief_workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
