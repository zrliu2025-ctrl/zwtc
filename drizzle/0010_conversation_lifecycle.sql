ALTER TABLE `conversation_preferences` ADD `archived` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `conversations` ADD `disbanded_at` integer;
--> statement-breakpoint
CREATE TRIGGER unarchive_incoming_message AFTER INSERT ON messages
WHEN NEW.sender_id IS NOT NULL
BEGIN
 UPDATE conversation_preferences SET archived=0, updated_at=NEW.created_at
 WHERE conversation_id=NEW.conversation_id AND user_id<>NEW.sender_id AND archived=1 AND muted=0;
END;
--> statement-breakpoint
CREATE TRIGGER closed_group_members BEFORE INSERT ON conversation_members
WHEN EXISTS (SELECT 1 FROM conversations WHERE id=NEW.conversation_id AND disbanded_at IS NOT NULL)
BEGIN
 SELECT RAISE(IGNORE);
END;
