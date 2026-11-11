-- Carry existing unresolved waits into the persistent notification center.
-- IDs match live callback notifications, so replaying the migration cannot duplicate them.
INSERT OR IGNORE INTO office_notifications
 (id,workspace_id,user_id,kind,title,body,conversation_id,task_id,created_at)
SELECT 'task-'||t.id||'-'||COALESCE(t.last_event_key,'legacy')||'-'||j.value,
 t.workspace_id,j.value,t.status,
 CASE t.status WHEN 'waiting_approval' THEN '任务等待你的审批'
 WHEN 'waiting_input' THEN '任务需要补充信息' ELSE '任务等待外部结果' END,
 COALESCE(json_extract(t.waiting,'$.message'),json_extract(t.waiting,'$.reason'),t.title),
 t.conversation_id,t.id,t.updated_at
FROM tasks t, json_each(COALESCE(t.waiting,'{}'),'$.assigned_to') j
JOIN principals p ON p.id=j.value AND p.kind='human'
WHERE t.status IN ('waiting_input','waiting_approval','waiting_external')
AND EXISTS(SELECT 1 FROM conversation_members cm WHERE cm.conversation_id=t.conversation_id AND cm.principal_id=j.value);
