import {DatabaseSync} from 'node:sqlite';
import {redactSecrets} from './responses.mjs';

export function createStewardContext({databasePath,workspaceId,agentId,platformUrl,fetcher=fetch,now=Date.now}){
 const db=new DatabaseSync(databasePath,{readOnly:true,timeout:5000});
 const one=(sql,...params)=>db.prepare(sql).get(...params),all=(sql,...params)=>db.prepare(sql).all(...params);
 async function collect(job){
  const task=one(`SELECT t.*,c.name conversation_name,w.name workspace_name,a.scope,a.owner_id FROM tasks t JOIN conversations c ON c.id=t.conversation_id JOIN workspaces w ON w.id=t.workspace_id JOIN agents a ON a.id=t.agent_id WHERE t.id=? AND t.agent_id=? AND t.workspace_id=? AND a.enabled=1`,job.task_id,agentId,workspaceId);
  const denied=()=>{throw new Error('当前任务或群聊授权已失效，系统管家没有读取其他会话的信息。');};
  if(!task||task.status!=='running'||task.lease_expires_at<=now()||task.conversation_id!==job.conversation_id)denied();
  if(!one('SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?',workspaceId,task.requested_by))denied();
  for(const pid of [task.requested_by,agentId])if(!one('SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',task.conversation_id,pid))denied();
  if(task.owner_id!==task.requested_by&&task.scope!=='team'&&(task.scope!=='groups'||!one('SELECT 1 FROM agent_grants WHERE agent_id=? AND conversation_id=?',agentId,task.conversation_id)))denied();
  const cid=task.conversation_id,stamp=now(),memberCount=one("SELECT COUNT(*) n FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id WHERE cm.conversation_id=? AND p.kind='human'",cid).n;
  // Everything published into a group must also be visible to its other members.
  const agents=all(`SELECT a.id,a.name,a.description,a.enabled,a.runtime,a.last_seen_at,v.manifest FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.version=a.version JOIN conversation_members cm ON cm.principal_id=a.id AND cm.conversation_id=? WHERE a.workspace_id=? AND (a.scope='team' OR (a.scope='groups' AND EXISTS(SELECT 1 FROM agent_grants g WHERE g.agent_id=a.id AND g.conversation_id=?)) OR (?=1 AND a.owner_id=?)) ORDER BY a.created_at LIMIT 30`,cid,workspaceId,cid,memberCount,task.requested_by).map(a=>{let manifest;try{manifest=JSON.parse(a.manifest);}catch{manifest={};}return {name:redactSecrets(a.name),description:redactSecrets(a.description).slice(0,300),connected:!!a.enabled&&(a.runtime==='embedded'||a.last_seen_at>stamp-90000),enabled:!!a.enabled,capabilities:(manifest.capabilities||[]).slice(0,12).map(c=>({id:c.id,name:redactSecrets(c.name),effect:c.effect}))};});
  const tasks=all('SELECT status,COUNT(*) count FROM tasks WHERE conversation_id=? GROUP BY status',cid);
  const resources=all(`SELECT r.name,r.type,r.status,r.last_reported_at FROM office_resources r WHERE r.workspace_id=? AND (r.scope='team' OR (r.scope='groups' AND EXISTS(SELECT 1 FROM office_grants g WHERE g.kind='resource' AND g.entity_id=r.id AND g.conversation_id=?)) OR (?=1 AND r.owner_id=?)) ORDER BY r.updated_at DESC LIMIT 20`,workspaceId,cid,memberCount,task.requested_by).map(r=>({name:redactSecrets(r.name),type:redactSecrets(r.type),status:r.last_reported_at>stamp-180000?r.status:'unknown',fresh:r.last_reported_at>stamp-180000}));
  const source=one('SELECT seq FROM messages WHERE id=?',task.message_id);
  const history=all(`SELECT m.sender_id,m.text,t.output FROM messages m LEFT JOIN tasks t ON t.id=json_extract(m.metadata,'$.artifact_task_id') WHERE m.conversation_id=? AND m.seq<? AND ((m.sender_id=? AND EXISTS(SELECT 1 FROM json_each(m.metadata,'$.mentions') j WHERE j.value=?)) OR (m.sender_id=? AND t.requested_by=? AND t.agent_id=?)) ORDER BY m.seq DESC LIMIT 8`,cid,source?.seq||0,task.requested_by,agentId,agentId,task.requested_by,agentId).reverse().map(m=>{let output;try{output=JSON.parse(m.output);}catch{}return {role:m.sender_id===agentId?'assistant':'user',content:redactSecrets(m.sender_id===agentId?output?.content||m.text:m.text).slice(0,2000)};});
  let platform={reachable:false};
  try{const response=await fetcher(platformUrl.replace(/\/$/,'')+'/api/health',{signal:AbortSignal.timeout(3000),redirect:'error'});const health=await response.json();platform={reachable:response.ok&&health.ok===true,version:typeof health.version==='string'?health.version:null};}catch{}
  return {facts:{checkedAt:new Date(stamp).toISOString(),scope:'current_conversation',workspace:task.workspace_name,conversation:task.conversation_name,humanMembers:memberCount,platform,agents,taskCounts:Object.fromEntries(tasks.map(t=>[t.status,t.count])),resources,permissions:{readOnly:!(JSON.parse(task.capability).platform_actions||[]).length,canExecuteCommands:false,canDispatchTasks:(JSON.parse(task.capability).platform_actions||[]).includes('task.dispatch'),canCreateGroups:(JSON.parse(task.capability).platform_actions||[]).includes('conversation.create'),canChangeSharing:false}},history};
 }
 return {collect,close:()=>db.close()};
}
