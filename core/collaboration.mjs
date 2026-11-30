import {fail,text,parse,stable,hash,now,one,rows,run,statement,json,body,changeStatement} from './util.mjs';
import {validate} from './contracts.mjs';

const terminal=new Set(['completed','failed','canceled','unavailable']);
const operationSchemas={
 'conversation.create':{type:'object',properties:{type:{const:'conversation.create'},name:{type:'string',minLength:1,maxLength:60},agent_ids:{type:'array',maxItems:16,uniqueItems:true,items:{type:'string'}}},required:['type','name','agent_ids'],additionalProperties:false},
 'conversation.invite_agents':{type:'object',properties:{type:{const:'conversation.invite_agents'},conversation_id:{type:'string'},agent_ids:{type:'array',minItems:1,maxItems:16,uniqueItems:true,items:{type:'string'}}},required:['type','conversation_id','agent_ids'],additionalProperties:false},
 'task.dispatch':{type:'object',properties:{type:{const:'task.dispatch'},conversation_id:{type:'string'},text:{type:'string',minLength:1,maxLength:8000},calls:{type:'array',minItems:1,maxItems:8,items:{type:'object',properties:{agent_id:{type:'string'},capability_id:{type:'string'},input:{type:'object'}},required:['agent_id','capability_id','input'],additionalProperties:false}}},required:['type','conversation_id','text','calls'],additionalProperties:false}
};

// Generic platform delegation. No Agent names, business handlers or host commands.
export function createCollaboration({db,services}){
 const inFlight=new Map();
 async function authorize(a,data,{waiting=false}={}){
  const t=await one(db,'SELECT * FROM tasks WHERE id=? AND agent_id=? AND workspace_id=?',text(data.task_id,'任务 ID',100),a.id,a.workspace_id);
  if(!t)fail(404,'TASK_NOT_FOUND','任务不存在');
  if(waiting){if(t.status!=='waiting_external')fail(409,'INVALID_STATE','任务不在等待子任务');}
  else if(t.status!=='running'||t.lease_expires_at<=now()||t.lease_hash!==await hash(String(data.lease_token||'')))fail(409,'LEASE_LOST','任务已停止或租约失效');
  const cap=parse(t.capability,{}),grants=cap.platform_actions||[];
  if(t.effect==='read'||!grants.length)fail(403,'PLATFORM_ACTION_DENIED','当前能力没有平台操作授权');
  const source=await services.conversation(t.conversation_id,t.requested_by);
  await services.canUse(a,source,t.requested_by);
  if(!await one(db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',source.id,a.id))fail(403,'AGENT_NOT_IN_CONVERSATION','执行 Agent 已不在来源群聊');
  return {t,grants,source};
 }
 async function target(t,cid){const c=await services.conversation(cid,t.requested_by);if(c.workspace_id!==t.workspace_id)fail(403,'WORKSPACE_MISMATCH','平台操作不能跨频道');if(c.kind!=='group')fail(400,'GROUP_REQUIRED','此操作需要群聊');return c;}
 async function agentsFor(t,ids,c=null){
  const result=[];
  for(const aid of ids){
   const a=await services.visibleAgent(aid,t.requested_by,t.workspace_id);
   if(!a.enabled)fail(409,'AGENT_DISABLED','目标 Agent 已停用');
   if(c)await services.canUse(a,c,t.requested_by);
   else if(a.owner_id!==t.requested_by&&a.scope!=='team')fail(403,'AGENT_SCOPE_DENIED','目标 Agent 尚未授权用于新群聊，请先联系维护者共享');
   result.push(a);
  }
  return result;
 }
 async function canPublish(t,cid){return !(await one(db,"SELECT COUNT(*) n FROM conversation_members s JOIN principals p ON p.id=s.principal_id WHERE s.conversation_id=? AND p.kind='human' AND NOT EXISTS(SELECT 1 FROM conversation_members d WHERE d.conversation_id=? AND d.principal_id=s.principal_id)",t.conversation_id,cid)).n;}
 async function safeConversation(t,c){return {id:c.id,name:await canPublish(t,c.id)?c.name:'协作群聊'};}
 async function catalog(a,data){
  const {t}=await authorize(a,data),uid=t.requested_by;
  const humans=(await one(db,"SELECT COUNT(*) n FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id WHERE cm.conversation_id=? AND p.kind='human'",t.conversation_id)).n;
  const available=await rows(db,`SELECT a.id,a.name,a.description,a.owner_id,a.scope,a.enabled,a.runtime,a.last_seen_at,v.manifest FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.version=a.version WHERE a.workspace_id=? AND a.enabled=1 AND (a.owner_id=? OR a.scope='team' OR (a.scope='groups' AND EXISTS(SELECT 1 FROM agent_grants g JOIN conversation_members cm ON cm.conversation_id=g.conversation_id WHERE g.agent_id=a.id AND cm.principal_id=?))) ORDER BY a.created_at LIMIT 50`,t.workspace_id,uid,uid);
  const agents=[];let size=0;
  for(const item of available){
   if(humans>1&&item.scope!=='team'&&!await one(db,'SELECT 1 FROM agent_grants WHERE agent_id=? AND conversation_id=?',item.id,t.conversation_id))continue;
   const manifest=parse(item.manifest,{}),entry={id:item.id,name:item.name,description:item.description.slice(0,240),connected:item.runtime==='embedded'||item.last_seen_at>now()-90000,can_join_new_group:item.owner_id===uid||item.scope==='team',capabilities:(manifest.capabilities||[]).filter(c=>item.id!==a.id&&!c.platform_actions?.length).slice(0,8).map(c=>({id:c.id,name:c.name,description:(c.description||'').slice(0,500),effect:c.effect,input_schema:c.input_schema}))};
   entry.allowed_conversation_ids=item.owner_id===uid||item.scope==='team'?null:(await rows(db,'SELECT g.conversation_id FROM agent_grants g JOIN conversation_members cm ON cm.conversation_id=g.conversation_id WHERE g.agent_id=? AND cm.principal_id=?',item.id,uid)).map(g=>g.conversation_id);entry.member_of=(await rows(db,'SELECT cm.conversation_id FROM conversation_members cm JOIN conversation_members human ON human.conversation_id=cm.conversation_id WHERE cm.principal_id=? AND human.principal_id=?',item.id,uid)).map(g=>g.conversation_id);if(!entry.capabilities.length)continue;
   size+=JSON.stringify(entry).length;if(size>55000)break;agents.push(entry);
  }
  const candidates=await rows(db,"SELECT c.id,c.name FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.workspace_id=? AND cm.principal_id=? AND c.kind='group' ORDER BY c.created_at LIMIT 50",t.workspace_id,uid),conversations=[];
  for(const c of candidates)if(humans===1||await canPublish(t,c.id))conversations.push(c);
  const source=await one(db,'SELECT kind FROM conversations WHERE id=?',t.conversation_id);
  const files=await rows(db,"SELECT f.id,f.name,f.current_version version FROM office_files f WHERE f.workspace_id=? AND (f.scope='team' OR (f.scope='groups' AND EXISTS(SELECT 1 FROM office_grants g WHERE g.kind='file' AND g.entity_id=f.id AND g.conversation_id=?))) ORDER BY f.updated_at DESC LIMIT 20",t.workspace_id,t.conversation_id);
  return {files,workspace_id:t.workspace_id,current_conversation_id:t.conversation_id,current_conversation_kind:source.kind,agents,conversations,limits:{actions:8,child_tasks:16},truncated:agents.length<available.filter(x=>x.id!==a.id).length};
 }
 async function resultsFor(t){
  const linked=await rows(db,'SELECT c.*,a.name agent_name FROM delegated_task_links l JOIN tasks c ON c.id=l.child_task_id JOIN agents a ON a.id=c.agent_id WHERE l.parent_task_id=? ORDER BY l.created_at,c.created_at',t.id),children=[];
  for(const child of linked){
   try{await target(t,child.conversation_id);}catch(error){if(error.status===403||error.status===404){children.push({id:child.id,conversation_id:child.conversation_id,title:'协作任务',agent_name:'Agent',status:'unavailable',percent:null,result_returned_to_group:false});continue;}throw error;}
   const publish=await canPublish(t,child.conversation_id),progress=parse(child.progress,{})||{};
   children.push({id:child.id,conversation_id:child.conversation_id,title:publish?child.title:'协作任务',agent_name:publish?child.agent_name:'Agent',status:child.status,percent:child.status==='completed'?100:Number.isFinite(progress.percent)?progress.percent:null,result_returned_to_group:!!await one(db,"SELECT 1 FROM messages WHERE conversation_id=? AND json_extract(metadata,'$.artifact_task_id')=?",child.conversation_id,child.id)});
  }
  const actions=await rows(db,"SELECT result FROM delegated_actions WHERE task_id=? AND status='completed' ORDER BY created_at",t.id),conversations=[];
  for(const action of actions){const cid=parse(action.result,{}).conversation?.id;if(!cid||conversations.some(c=>c.id===cid))continue;try{conversations.push(await safeConversation(t,await target(t,cid)));}catch(error){if(![403,404].includes(error.status))throw error;}}
  return {children,conversations,all_finished:!!children.length&&children.every(c=>terminal.has(c.status))};
 }
 async function prepare(a,t,op,key){
  if(op.type==='conversation.create'){await agentsFor(t,op.agent_ids);return {};}
  const c=await target(t,op.conversation_id);
  if(op.type==='conversation.invite_agents'){await agentsFor(t,op.agent_ids,c);return {c};}
  const others=(await one(db,'SELECT COUNT(*) n FROM delegated_task_links WHERE parent_task_id=? AND action_key<>?',t.id,key)).n;
  if(others+op.calls.length>16)fail(400,'CHILD_TASK_LIMIT','单次协作最多分派 16 个子任务');
  const agents=await agentsFor(t,op.calls.map(c=>c.agent_id),c);
  for(let i=0;i<op.calls.length;i++){
   const call=op.calls[i],agent=agents[i],version=await one(db,'SELECT manifest FROM agent_versions WHERE agent_id=? AND version=?',agent.id,agent.version),cap=parse(version.manifest).capabilities.find(c=>c.id===call.capability_id);
   if(agent.id===a.id||cap?.platform_actions?.length)fail(400,'COLLABORATION_RECURSION','不能通过分派继续扩大平台操作授权');
   if(!cap)fail(400,'CAPABILITY_NOT_FOUND','目标 Agent 没有这个能力');
   if(!await one(db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',c.id,agent.id))fail(409,'AGENT_NOT_IN_CONVERSATION','请先邀请目标 Agent 加入群聊');
   validate(cap.input_schema,call.input,'子任务输入');
  }
  return {c};
 }
 async function action(a,data){
  const {t,grants}=await authorize(a,data),key=text(data.action_key,'操作标识',64),op=data.operation;
  if(!op||!operationSchemas[op.type]||!grants.includes(op.type))fail(403,'PLATFORM_ACTION_DENIED','当前任务未授权此平台操作');
  validate(operationSchemas[op.type],op,'平台操作');
  const fingerprint=await hash(stable(op)),existing=await one(db,'SELECT * FROM delegated_actions WHERE task_id=? AND action_key=?',t.id,key);
  if(existing&&existing.fingerprint!==fingerprint)fail(409,'ACTION_CONFLICT','同一操作标识不能改为不同的操作');
  const flightKey=t.id+':'+key;if(inFlight.has(flightKey))return inFlight.get(flightKey);
  // Validate current rights before both execution and replay.
  await prepare(a,t,op,key);
  if(existing?.status==='completed')return {...parse(existing.result),deduplicated:true};
  if(!existing&&(await one(db,'SELECT COUNT(*) n FROM delegated_actions WHERE task_id=?',t.id)).n>=8)fail(400,'ACTION_LIMIT','单次协作最多执行 8 个平台操作');
  if(existing?.processing_until>now())fail(409,'ACTION_IN_PROGRESS','同一步操作正在处理，请稍后重试相同标识');
  const leaseGuard="EXISTS(SELECT 1 FROM tasks WHERE id=? AND agent_id=? AND status='running' AND lease_hash=? AND lease_expires_at>?)";
  const stamp=now();
  if(!existing){const claimed=await run(db,`INSERT OR IGNORE INTO delegated_actions(task_id,action_key,action,fingerprint,status,processing_until,created_at,updated_at) SELECT ?,?,?,?,'pending',?,?,? WHERE ${leaseGuard}`,t.id,key,op.type,fingerprint,stamp+15000,stamp,stamp,t.id,a.id,t.lease_hash,stamp);if(!claimed.meta.changes)fail(409,'ACTION_IN_PROGRESS','操作已开始或任务租约失效，请重试相同标识');}
  else{const claimed=await run(db,`UPDATE delegated_actions SET processing_until=?,updated_at=? WHERE task_id=? AND action_key=? AND status='pending' AND processing_until<=? AND ${leaseGuard}`,stamp+15000,stamp,t.id,key,stamp,t.id,a.id,t.lease_hash,stamp);if(!claimed.meta.changes)fail(409,'ACTION_IN_PROGRESS','操作正在处理或任务已停止');}
  const work=(async()=>{
   let result,message;
   if(op.type==='conversation.create'){
    const cid='conv_'+(await hash('delegated:'+t.id+':'+key)).slice(0,32),members=[...op.agent_ids];
    if(a.owner_id===t.requested_by||a.scope==='team')members.push(a.id);
    await services.createConversation(t.requested_by,t.workspace_id,{name:op.name,members:[...new Set(members)]},{conversationId:cid});
    const c=await target(t,cid);result={action_key:key,action:op.type,conversation:await safeConversation(t,c)};message='已创建协作群聊：'+result.conversation.name;
   }else if(op.type==='conversation.invite_agents'){
    const c=await target(t,op.conversation_id);await services.addMembers(t.requested_by,c.id,op.agent_ids);
    result={action_key:key,action:op.type,conversation:await safeConversation(t,c),invited_count:op.agent_ids.length};message=`已向${result.conversation.name}邀请 ${op.agent_ids.length} 个 Agent`;
   }else{
    const c=await target(t,op.conversation_id),sent=await services.sendMessage(t.requested_by,c.id,{text:op.text,calls:op.calls,client_id:'delegated-'+(await hash(t.id+':'+key)).slice(0,40)},{delegatedByTask:t.id});
    await db.batch(sent.task_ids.map(id=>statement(db,'INSERT OR IGNORE INTO delegated_task_links(parent_task_id,child_task_id,conversation_id,action_key,created_at) VALUES(?,?,?,?,?)',[t.id,id,c.id,key,now()])));
    result={action_key:key,action:op.type,conversation:await safeConversation(t,c),task_ids:sent.task_ids};message=`已向${result.conversation.name}分派 ${sent.task_ids.length} 个任务，进度与结果将回传到执行群聊`;
   }
   const eventKey='platform-action-'+key,payload={message,action:op.type,action_key:key},finger=await hash(stable(payload));
   await db.batch([statement(db,"UPDATE delegated_actions SET status='completed',result=?,processing_until=0,updated_at=? WHERE task_id=? AND action_key=? AND fingerprint=?",[JSON.stringify(result),now(),t.id,key,fingerprint]),statement(db,"INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) VALUES(?,?,?,'message',?,?)",[t.id,eventKey,finger,JSON.stringify(payload),now()]),statement(db,"INSERT OR IGNORE INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) VALUES(?,?,?,?,'text',?,?)",['action-'+t.id+'-'+key,t.conversation_id,a.id,message,JSON.stringify({task_id:t.id,platform_action:key}),now()]),changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:'task.updated',entityId:t.id,key:'action-change-'+t.id+'-'+key})]);
   return result;
  })();
  inFlight.set(flightKey,work);
  try{return await work;}catch(error){await run(db,"UPDATE delegated_actions SET processing_until=0 WHERE task_id=? AND action_key=? AND status='pending'",t.id,key);throw error;}finally{inFlight.delete(flightKey);}
 }
 async function sync(a){
  const parents=await rows(db,"SELECT DISTINCT t.* FROM tasks t JOIN delegated_task_links l ON l.parent_task_id=t.id WHERE t.agent_id=? AND t.status='waiting_external' ORDER BY t.updated_at LIMIT 20",a.id);
  for(const t of parents){
   try{await authorize(a,{task_id:t.id},{waiting:true});}
   catch(error){if(![403,404].includes(error.status))throw error;const key='delegation-access-revoked',message='来源群聊授权已撤销，管家停止后续协调。';await db.batch([statement(db,"UPDATE tasks SET status='failed',error=?,revision=revision+1,updated_at=? WHERE id=? AND status='waiting_external'",[message,now(),t.id]),statement(db,"INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) VALUES(?,?,?,'failed',?,?)",[t.id,key,key,JSON.stringify({message}),now()]),changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:'task.failed',entityId:t.id,key:'revoked-'+t.id})]);continue;}
   const result=await resultsFor(t),done=result.children.filter(c=>terminal.has(c.status)).length;
   const key='delegation-sync-'+(await hash(stable(result.children.map(c=>({id:c.id,status:c.status,percent:c.percent}))))).slice(0,24);
   if(await one(db,'SELECT 1 FROM task_events WHERE task_id=? AND event_key=?',t.id,key))continue;
   const progress={percent:Math.floor(done*100/result.children.length),message:`子任务已结束 ${done}/${result.children.length}，进度和结果回到各自执行群聊`},state=result.all_finished?'queued':'waiting_external',guard='EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)';
   await db.batch([statement(db,'UPDATE tasks SET status=?,progress=?,waiting=CASE WHEN ? THEN NULL ELSE waiting END,revision=revision+1,last_event_key=?,updated_at=? WHERE id=? AND status=\'waiting_external\' AND revision=?',[state,JSON.stringify(progress),result.all_finished?1:0,key,now(),t.id,t.revision]),statement(db,`INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,?,?,? WHERE ${guard}`,[t.id,key,key,result.all_finished?'queued':'progress',JSON.stringify(progress),now(),t.id,key]),statement(db,`INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'task.updated',?,? WHERE ${guard}`,['sync-'+t.id+'-'+key,t.workspace_id,t.conversation_id,t.id,now(),t.id,key])]);
  }
 }
 async function agentRoute(a,request,url){
  if(!url.pathname.startsWith('/api/agent/collaboration/'))return null;
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请使用 POST');const data=await body(request);
  if(url.pathname==='/api/agent/collaboration/context')return json(await catalog(a,data));
  if(url.pathname==='/api/agent/collaboration/action')return json(await action(a,data));
  if(url.pathname==='/api/agent/collaboration/results'){const {t}=await authorize(a,data);return json(await resultsFor(t));}
  fail(404,'NOT_FOUND','平台协作接口不存在');
 }
 return {agentRoute,sync};
}
