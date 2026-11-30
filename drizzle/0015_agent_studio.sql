CREATE TABLE `agent_studio_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`draft` text NOT NULL,
	`messages` text DEFAULT '[]' NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`tested_revision` integer,
	`agent_id` text,
	`template` text,
	`device_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `principals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`device_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_studio_sessions_agent_id_unique` ON `agent_studio_sessions` (`agent_id`);--> statement-breakpoint
CREATE INDEX `studio_owner_workspace` ON `agent_studio_sessions` (`owner_id`,`workspace_id`,`updated_at`);