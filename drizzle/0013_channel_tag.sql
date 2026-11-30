ALTER TABLE `workspaces` ADD `channel_tag` text;--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_channel_tag_unique` ON `workspaces` (`channel_tag`);--> statement-breakpoint
-- Keep legacy workspace IDs, memberships and invitations intact.
WITH numbered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS ordinal
  FROM workspaces WHERE substr(id, 1, 3) <> 'ps_'
)
UPDATE workspaces
SET channel_tag = (SELECT printf('#%06d', ordinal % 1000000) FROM numbered WHERE numbered.id = workspaces.id)
WHERE substr(id, 1, 3) <> 'ps_';
--> statement-breakpoint
CREATE TRIGGER workspaces_require_channel_tag BEFORE INSERT ON workspaces
WHEN (substr(NEW.id, 1, 3) <> 'ps_' AND
      (NEW.channel_tag IS NULL OR NEW.channel_tag NOT GLOB '#[0-9][0-9][0-9][0-9][0-9][0-9]'))
  OR (substr(NEW.id, 1, 3) = 'ps_' AND NEW.channel_tag IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'INVALID_CHANNEL_TAG');
END;
--> statement-breakpoint
CREATE TRIGGER workspaces_stable_channel_tag BEFORE UPDATE OF channel_tag ON workspaces
WHEN NEW.channel_tag IS NOT OLD.channel_tag
BEGIN
  SELECT RAISE(ABORT, 'IMMUTABLE_CHANNEL_TAG');
END;
