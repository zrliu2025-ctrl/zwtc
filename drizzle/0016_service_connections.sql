CREATE TABLE `agent_service_connections` (
	`agent_id` text PRIMARY KEY NOT NULL,
	`base_url` text NOT NULL,
	`read_path` text NOT NULL,
	`query_param` text DEFAULT '' NOT NULL,
	`read_rules` text DEFAULT '[]' NOT NULL,
	`token_enc` text,
	`verified_at` integer NOT NULL,
	FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
