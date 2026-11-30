CREATE TABLE `studio_versions` (
	`agent_id` text NOT NULL,
	`version` text NOT NULL,
	`blueprint` text NOT NULL,
	PRIMARY KEY(`agent_id`, `version`),
	FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `agent_studio_sessions` ADD `editing_agent_id` text REFERENCES agents(id);--> statement-breakpoint
ALTER TABLE `agent_studio_sessions` ADD `base_version` text;
--> statement-breakpoint
UPDATE office_notifications AS n SET read_at=COALESCE((SELECT updated_at FROM tasks WHERE id=n.task_id),n.created_at)
WHERE read_at IS NULL AND kind='waiting_approval' AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=n.task_id AND t.status<>'waiting_approval');
--> statement-breakpoint
CREATE TRIGGER resolve_task_approval AFTER UPDATE OF status ON tasks
WHEN OLD.status='waiting_approval' AND NEW.status<>'waiting_approval'
BEGIN
 UPDATE office_notifications SET read_at=COALESCE(read_at,NEW.updated_at),
 body=CASE WHEN json_extract(NEW.progress,'$.decision')='rejected' THEN '审批已拒绝' WHEN NEW.status='canceled' THEN '审批已结束' ELSE '审批已处理' END
 WHERE task_id=NEW.id AND kind='waiting_approval' AND body NOT IN ('审批已拒绝','审批已处理','审批已结束');
END;
--> statement-breakpoint
UPDATE tasks AS t SET title=COALESCE(NULLIF(substr(trim(replace(replace(coalesce(json_extract(input,'$.text'),''), '@'||(SELECT name FROM agents WHERE id=t.agent_id),''),char(10),' ')),1,80),''),json_extract(capability,'$.name'),title)
WHERE title=(SELECT name FROM agents WHERE id=t.agent_id)||' · '||json_extract(capability,'$.name');
--> statement-breakpoint
UPDATE office_notifications AS n SET body=CASE WHEN kind='waiting_approval' AND EXISTS(SELECT 1 FROM tasks WHERE id=n.task_id AND status<>'waiting_approval') THEN '审批已处理' WHEN kind='failed' THEN '任务执行失败' ELSE title END,title=(SELECT title FROM tasks WHERE id=n.task_id)
WHERE task_id IS NOT NULL AND kind IN ('waiting_input','waiting_approval','waiting_external','completed','failed','effect_unknown') AND EXISTS(SELECT 1 FROM tasks WHERE id=n.task_id);
