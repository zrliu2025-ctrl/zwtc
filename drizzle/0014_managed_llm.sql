CREATE TABLE `agent_model_configs` (
	`agent_id` text PRIMARY KEY NOT NULL,
	`deployment` text NOT NULL,
	`protocol` text NOT NULL,
	`base_url` text NOT NULL,
	`model_name` text NOT NULL,
	`api_key_enc` text,
	`api_key_hint` text,
	`custom_headers_enc` text,
	`persona_config` text NOT NULL,
	`runtime_config` text NOT NULL,
	`last_verified_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
