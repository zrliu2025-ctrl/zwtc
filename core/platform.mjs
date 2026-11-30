import {agentSharingService,agentVisibilitySql,memberGrantSql} from './agent-sharing.mjs';
import {createCompanion,callsCompanion,petKey} from './companion.mjs';
import {ApiError,fail,id,token,hash,now,parse,stable,text,json,body,statement,rows,one,run,changeStatement,requireWrite} from './util.mjs';
import {createOffice} from './office.mjs';
import {createPeople} from './people.mjs';
import {createCollaboration} from './collaboration.mjs';
import {createAgentTools} from './agent-tools.mjs';
import {normalizeManifest,validate,eventTypes} from './contracts.mjs';

export function createPlatform({db,authenticateUser,authMode='local',onWorkspaceReady=async()=>{},leaseMs=30000,fileStore,voiceService,personalEnabled=false,managedModels=null,studio=null,serviceApis=null}){
 const services={db};
 const companion=createCompanion(db,services);services.companion=companion;
 const office=createOffice({db,services,fileStore});Object.assign(services,{office,fileStore});
 const people=createPeople({db,services,authMode});services.people=people;
 const collaboration=createCollaboration({db,services});
 const agentTools=createAgentTools({db,services,office,fileStore});
 const getUser=async request=>{const user=await authenticateUser(request);if(!user)fail(401,'AUTH_REQUIRED','请先登录');return user;};
 async function member(workspaceId,userId,admin=false){const m=await one(db,'SELECT * FROM workspace_members WHERE workspace_id=? AND user_id=?',workspaceId,userId);if(!m)fail(404,'WORKSPACE_NOT_FOUND','工作空间不存在或无权访问');if(admin&&!['owner','admin'].includes(m.role))fail(403,'ADMIN_REQUIRED','需要空间管理员权限');return m;}
 async function conversation(conversationId,userId){const c=await one(db,'SELECT c.* FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id WHERE c.id=? AND m.principal_id=?',conversationId,userId);if(!c)fail(404,'CONVERSATION_NOT_FOUND','会话不存在或无权访问');await member(c.workspace_id,userId);return c;}
 async function visibleAgent(agentId,userId,workspaceId){const a=await one(db,`SELECT a.* FROM agents a WHERE a.id=? AND a.workspace_id=? AND ${agentVisibilitySql}`,agentId,workspaceId,userId,userId,userId);if(!a)fail(404,'AGENT_NOT_FOUND','Agent 不存在或未向你共享');return a;}
 async function canUse(a,c,userId){await visibleAgent(a.id,userId,c.workspace_id);if(a.scope==='groups'&&a.owner_id!==userId&&!await one(db,'SELECT 1 FROM agent_grants WHERE agent_id=? AND conversation_id=?',a.id,c.id))fail(403,'AGENT_SCOPE_DENIED','此 Agent 未共享给当前群聊');}
 async function createWorkspace(userId,name,{workspaceId=id('ws'),conversationId=id('conv'),channelTag=null}={}){
  name=text(name,'频道名称',60);const created=now();
  // Allocate the first free suffix in the same SQLite write as a default channel's creation.
  const insertWorkspace=statement(db,`INSERT INTO workspaces(id,name,owner_id,created_at,channel_tag)
    VALUES(?,?,?,?,COALESCE(?,(
      WITH candidates(n) AS (
        SELECT 0 UNION ALL SELECT CAST(substr(channel_tag,2) AS INTEGER)+1
        FROM workspaces WHERE channel_tag IS NOT NULL AND channel_tag<'#999999'
      )
      SELECT printf('#%06d',n) FROM candidates
      WHERE NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.channel_tag=printf('#%06d',n))
      ORDER BY n LIMIT 1
    ))) ON CONFLICT(id) DO NOTHING`,[workspaceId,name,userId,created,channelTag]);
  try{
   await db.batch([insertWorkspace,statement(db,"INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role,created_at) VALUES(?,?,'owner',?)",[workspaceId,userId,created]),statement(db,"INSERT OR IGNORE INTO conversations(id,workspace_id,name,kind,owner_id,created_at) VALUES(?,?,'团队协作','group',?,?)",[conversationId,workspaceId,userId,created]),statement(db,'INSERT OR IGNORE INTO conversation_members(conversation_id,principal_id,last_read_seq,created_at) VALUES(?,?,0,?)',[conversationId,userId,created]),changeStatement(db,{workspaceId,type:'workspace.created',entityId:workspaceId,key:'created-'+workspaceId})]);
  }catch(error){
   const reason=String(error.message)+' '+String(error.cause?.message||'');
   if(reason.includes('UNIQUE constraint failed: workspaces.channel_tag'))fail(409,'CHANNEL_TAG_TAKEN','这个频道编号已被使用，请换一个六位数字。');
   if(!channelTag&&reason.includes('INVALID_CHANNEL_TAG'))fail(409,'CHANNEL_TAG_EXHAUSTED','可用频道编号已用尽');
   throw error;
  }
  const w=await one(db,'SELECT * FROM workspaces WHERE id=?',workspaceId);await onWorkspaceReady({workspace:w,userId,conversationId,services});return w;
 }
 async function ensureWorkspace(userId,name='wnds 实验室'){
  const existing=await one(db,'SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at LIMIT 1',userId);
  if(existing)return existing;
  return createWorkspace(userId,name,{workspaceId:'ws_'+userId,conversationId:'conv_'+userId});
 }
 async function externalIdentity(subject,name){let u=await one(db,'SELECT * FROM principals WHERE external_subject=?',subject);if(u)return u;const uid=id('usr');await run(db,"INSERT OR IGNORE INTO principals(id,kind,name,external_subject,created_at) VALUES(?,'human',?,?,?)",uid,name||'空间成员',subject,now());return one(db,'SELECT * FROM principals WHERE external_subject=?',subject);}
 async function workspaceFor(userId,wid){if(wid){await member(wid,userId);return one(db,'SELECT * FROM workspaces WHERE id=?',wid);}return ensureWorkspace(userId);}
 async function sharingGroups(userId,workspaceId,scope,groups=[]){
  if(!['private','team','groups'].includes(scope))fail(400,'INVALID_SCOPE','共享范围不正确');
  if(scope!=='groups')return [];
  if(!Array.isArray(groups)||groups.length>100||groups.some(cid=>typeof cid!=='string'))fail(400,'INVALID_GROUPS','共享群聊列表不正确');
  const selected=[...new Set(groups)];if(!selected.length)fail(400,'GROUP_REQUIRED','请选择至少一个群聊');
  for(const cid of selected){const c=await conversation(cid,userId);if(c.workspace_id!==workspaceId)fail(400,'WORKSPACE_MISMATCH','共享群聊不属于当前频道');if(c.kind!=='group')fail(400,'GROUP_REQUIRED','只能共享到群聊');}
  return selected;
 }
 const {validateSharing,getSharing,grantStatements}=agentSharingService(db,sharingGroups);
 async function registerAgent(userId,workspaceId,value,{runtime='pull',handlerKey=null,fixedId=null,scope='private',groups=[],member_ids=[],initialConversation=null,configStatement=null}={}){
  await member(workspaceId,userId);const sharing=await validateSharing(userId,workspaceId,{scope,groups,member_ids});const manifest=normalizeManifest(value),agentId=fixedId||id('agt'),secret=runtime==='pull'?token('zw_agent'):null,secretHash=secret?await hash(secret):null,created=now();
  if(fixedId&&await one(db,'SELECT id FROM agents WHERE id=?',fixedId))return {agent_id:fixedId};
  if(await one(db,'SELECT id FROM agents WHERE workspace_id=? AND (name=? OR agent_key=?)',workspaceId,manifest.name,manifest.agent_key))fail(409,'AGENT_ALREADY_EXISTS','名称或 Agent key 已存在；请发布新版本或使用其他名称');
  try{await db.batch([statement(db,"INSERT INTO principals(id,kind,name,created_at) VALUES(?,'agent',?,?)",[agentId,manifest.name,created]),statement(db,'INSERT INTO agents(id,workspace_id,owner_id,agent_key,name,description,version,scope,enabled,runtime,handler_key,token_hash,last_seen_at,metadata,created_at) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)',[agentId,workspaceId,userId,manifest.agent_key,manifest.name,manifest.description,manifest.version,scope,runtime,handlerKey,secretHash,runtime==='embedded'?created:null,JSON.stringify(manifest.metadata),created]),statement(db,'INSERT INTO agent_versions(agent_id,version,manifest,created_at) VALUES(?,?,?,?)',[agentId,manifest.version,JSON.stringify(manifest),created]),statement(db,'INSERT INTO installations(user_id,agent_id) VALUES(?,?)',[userId,agentId]),...(configStatement?[configStatement(agentId)]:[]),...grantStatements(agentId,sharing),...(initialConversation?[statement(db,'INSERT OR IGNORE INTO conversation_members(conversation_id,principal_id,last_read_seq,created_at) VALUES(?,?,0,?)',[initialConversation,agentId,created])]:[]),changeStatement(db,{workspaceId,audienceUserId:scope==='private'?userId:null,type:'agent.registered',entityId:agentId})]);}catch(e){if(String(e.message).includes('UNIQUE'))fail(409,'AGENT_ALREADY_EXISTS','Agent 已被注册');throw e;}
  return {agent_id:agentId,token:secret,token_once:true,protocol:'zhiwu-pull-v1',workspace_id:workspaceId};
 }
 async function agentAuth(request){const raw=request.headers.get('authorization')?.replace(/^Bearer /i,'');if(!raw||!raw.startsWith('zw_agent_'))fail(401,'AGENT_AUTH_REQUIRED','需要 Agent 凭证');const a=await one(db,'SELECT * FROM agents WHERE token_hash=?',await hash(raw));if(!a)fail(401,'AGENT_TOKEN_INVALID','Agent 凭证无效或已撤销');if(!a.enabled)fail(403,'AGENT_DISABLED','Agent 已停用');return a;}
 async function createConversation(userId,workspaceId,data,{conversationId=null,approval=null}={}){await member(workspaceId,userId);const kind=data.kind==='direct'?'direct':'group';const members=[...new Set([userId,...(Array.isArray(data.members)?data.members:[])])];if(members.length>100)fail(400,'MEMBER_LIMIT','单次最多添加 100 位成员');for(const pid of members){const p=await one(db,'SELECT * FROM principals WHERE id=?',pid);if(!p)fail(400,'MEMBER_INVALID','成员不存在');if(p.kind==='human')await member(workspaceId,pid);else await visibleAgent(pid,userId,workspaceId);}
  const name=text(data.name,'群聊名称',60),cid=conversationId||id('conv'),created=now();if(conversationId){const existing=await one(db,'SELECT * FROM conversations WHERE id=?',cid);if(existing){if(existing.workspace_id!==workspaceId||existing.owner_id!==userId||existing.kind!==kind)fail(409,'CONVERSATION_CONFLICT','群聊操作标识冲突');await conversation(cid,userId);return {id:cid};}}const directKey=kind==='direct'?workspaceId+':'+members.slice().sort().join(':'):null;
  if(kind==='direct'){const old=await one(db,'SELECT id FROM conversations WHERE direct_key=?',directKey);if(old)return {id:old.id};}
  const guard=approval?' WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)':'',args=approval?[approval.id,approval.key]:[];
  const inserts=[statement(db,'INSERT INTO conversations(id,workspace_id,name,kind,owner_id,direct_key,created_at) SELECT ?,?,?,?,?,?,?'+guard,[cid,workspaceId,name,kind,userId,directKey,created,...args]),
   ...members.map(pid=>statement(db,'INSERT INTO conversation_members(conversation_id,principal_id,last_read_seq,created_at) SELECT ?,?,0,?'+guard,[cid,pid,created,...args])),
   statement(db,"INSERT INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'conversation.created',?,?"+guard,[id('chg'),workspaceId,cid,cid,created,...args])];
  if(approval)return inserts;
  try{await db.batch(inserts);}catch(error){if(!conversationId)throw error;const existing=await one(db,'SELECT * FROM conversations WHERE id=?',cid);if(!existing||existing.workspace_id!==workspaceId||existing.owner_id!==userId||existing.kind!==kind)throw error;await conversation(cid,userId);}return {id:cid};
 }
 async function addMembers(userId,cid,pids){const c=await conversation(cid,userId);if(cid.startsWith('pdm_'))fail(403,'PERSONAL_CHAT','此对话仅供本人与小智使用');if(!Array.isArray(pids)||pids.length>30)fail(400,'MEMBER_INVALID','请选择有效成员');const valid=[...new Set(pids)];for(const pid of valid){const p=await one(db,'SELECT * FROM principals WHERE id=?',pid);if(!p)fail(400,'MEMBER_INVALID','成员不存在');if(p.kind==='human')await member(c.workspace_id,pid);else{const a=await visibleAgent(pid,userId,c.workspace_id);await canUse(a,c,userId);}}
  await db.batch([...valid.map(pid=>statement(db,'INSERT OR IGNORE INTO conversation_members(conversation_id,principal_id,last_read_seq,created_at) SELECT ?,?,0,? WHERE EXISTS(SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?)',[cid,pid,now(),cid,userId])),changeStatement(db,{workspaceId:c.workspace_id,conversationId:cid,type:'conversation.members',entityId:cid})]);return {ok:true};
 }
 async function removeGroup(userId,cid,disband){
  const c=await one(db,'SELECT * FROM conversations WHERE id=?',cid);
  if(disband&&c?.disbanded_at&&c.owner_id===userId){await member(c.workspace_id,userId);return {ok:true};}
  await conversation(cid,userId);
  if(c.kind!=='group')fail(400,'GROUP_REQUIRED','此操作仅适用于群聊');
  if(disband&&c.owner_id!==userId)fail(403,'GROUP_OWNER_REQUIRED','只有群主可以解散群聊');
  if(!disband&&c.owner_id===userId)fail(409,'GROUP_OWNER','群主可以解散群聊，或将其归档');
  const stamp=now(),key=id('group_change'),recipients=disband?'':' AND cm.principal_id=?';
  const taskScope=disband?'':' AND requested_by=?',ruleScope=disband?'':' AND owner_id=?';
  const scope=disband?[cid]:[cid,userId];
  const statements=[
   // Deliver the last update to each former member even after their membership is removed.
   statement(db,`INSERT INTO changes(id,workspace_id,audience_user_id,type,entity_id,created_at)
    SELECT ?||cm.principal_id,?,cm.principal_id,?,?,? FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id
    WHERE cm.conversation_id=? AND p.kind='human'${recipients}`,
    [key,c.workspace_id,disband?'conversation.disbanded':'conversation.left',cid,stamp,...scope]),
   statement(db,`UPDATE tasks SET status='canceled',effect_status=CASE WHEN status='running' AND effect='external_write' THEN 'unknown' ELSE effect_status END,
    lease_hash=NULL,lease_expires_at=NULL,revision=revision+1,last_event_key=?,updated_at=?
    WHERE conversation_id=? AND status NOT IN ('completed','failed','canceled')${taskScope}`,[key,stamp,...scope]),
   statement(db,`INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at)
    SELECT id,?,?,'canceled',?,? FROM tasks WHERE conversation_id=? AND last_event_key=?`,
    [key,key,JSON.stringify({message:disband?'群聊已解散，任务已取消':'发起人已退出群聊，任务已取消',by:userId}),stamp,cid,key]),
   statement(db,`UPDATE automation_rules SET enabled=0,next_run_at=NULL,revision=revision+1,updated_at=? WHERE conversation_id=? AND enabled=1${ruleScope}`,[stamp,...scope]),
   statement(db,`DELETE FROM conversation_preferences WHERE conversation_id=?${disband?'':' AND user_id=?'}`,scope)
  ];
  if(disband){
   statements.push(statement(db,'UPDATE conversations SET disbanded_at=COALESCE(disbanded_at,?) WHERE id=?',[stamp,cid]),
    statement(db,'DELETE FROM agent_grants WHERE conversation_id=?',[cid]),statement(db,'DELETE FROM office_grants WHERE conversation_id=?',[cid]),
    statement(db,"UPDATE work_items SET status='canceled',revision=revision+1,updated_at=? WHERE conversation_id=? AND status NOT IN ('completed','canceled')",[stamp,cid]));
  }else statements.push(changeStatement(db,{workspaceId:c.workspace_id,conversationId:cid,type:'conversation.members',entityId:cid}));
  statements.push(statement(db,`DELETE FROM conversation_members WHERE conversation_id=?${disband?'':' AND principal_id=?'}`,scope));
  await db.batch(statements);
  return {ok:true};
 }
 function taskTitle(job,content){
  const raw=job.input?.text||job.input?.title||content;
  const request=typeof raw==='string'?raw.replaceAll('@'+job.agent.name,'').trim().split(/\r?\n/)[0]:'';
  return Array.from(request||job.cap.name||'协作请求').slice(0,80).join('');
 }
 async function sendMessage(userId,cid,data,context={}){const c=await conversation(cid,userId),content=text(data.text??'','消息',16000,!Array.isArray(data.file_ids)||!data.file_ids.length),clientId=text(data.client_id,'消息去重标识',100);const calls=Array.isArray(data.calls)?[...data.calls]:[];if(personalEnabled&&!calls.length&&cid==='pdm_'+userId&&content)calls.push({agent_id:'pet_'+userId,capability_id:'personal.chat',input:{text:content}});if(calls.length>8)fail(400,'CALL_LIMIT','一条消息最多调用 8 个 Agent');if(new Set(calls.map(x=>x.agent_id)).size!==calls.length)fail(400,'DUPLICATE_AGENT','同一条消息不要重复调用同一个 Agent');const personalContext=data.personal_context&&cid==='pdm_'+userId?await companion.secretary.context(userId,data.personal_context):null;const refs=await office.prepareMessage(userId,c,data);const digest=await hash(stable({text:content,calls,...(personalContext?{personalContext}:{}),mentions:refs.mentions,files:refs.files,...(refs.reply?{reply_to:refs.reply.id}:{}),...(context.resourceId?{resource_id:context.resourceId}:{}),...(context.workItemId?{work_item_id:context.workItemId}:{})}));const old=await one(db,'SELECT * FROM messages WHERE conversation_id=? AND sender_id=? AND client_id=?',cid,userId,clientId);if(old){if(old.fingerprint!==digest)fail(409,'IDEMPOTENCY_CONFLICT','同一消息标识已用于其他内容');return {message_id:old.id,task_ids:parse(old.metadata,{}).task_ids||[],deduplicated:true};}
  const created=now(),mid=id('msg'),jobs=[];
  for(const call of calls){const a=await visibleAgent(call.agent_id,userId,c.workspace_id);await canUse(a,c,userId);if(a.handler_key===petKey&&cid!=='pdm_'+userId)fail(409,'PERSONAL_CHAT','请使用群内 @我的小智 或打开私人对话');if(!await one(db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',cid,a.id))fail(409,'AGENT_NOT_IN_CONVERSATION','先邀请 Agent 加入当前群聊');if(!a.enabled)fail(409,'AGENT_DISABLED',`${a.name} 已停用`);const version=await one(db,'SELECT manifest FROM agent_versions WHERE agent_id=? AND version=?',a.id,a.version),manifest=parse(version.manifest),cap=manifest.capabilities.find(x=>x.id===(call.capability_id||manifest.capabilities[0].id));if(!cap)fail(400,'CAPABILITY_NOT_FOUND','能力不存在');const input=call.input??{text:content};validate(cap.input_schema,input,'任务输入');const approval=context.delegatedByTask&&cap.effect==='external_write'?{message:'此子任务将执行外部操作，请发起人确认后再执行。',assigned_to:[userId],schema:{type:'object',properties:{approved:{type:'boolean',const:true,title:'同意执行此任务的外部操作'}},required:['approved'],additionalProperties:false}}:null;jobs.push({id:id('task'),agent:a,cap,input,initialState:approval?'waiting_approval':'queued',approval});}
  const statements=[statement(db,"INSERT OR IGNORE INTO messages(id,conversation_id,sender_id,client_id,fingerprint,text,kind,metadata,created_at) SELECT ?,?,?,?,?,?,'text',?,? WHERE EXISTS(SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM messages WHERE id=?))",[mid,cid,userId,clientId,digest,content,JSON.stringify({...(personalContext?{personal_context:personalContext}:{}),mentions:jobs.map(j=>j.agent.id),human_mentions:refs.mentions,file_ids:refs.files,...(refs.fileInfo.length?{files:refs.fileInfo}:{}),task_ids:jobs.map(j=>j.id),...(refs.reply?{reply_to:refs.reply}:{}),...(context.automationRunId?{automation_run_id:context.automationRunId}:{}),context:{...(context.resourceId?{resource_id:context.resourceId}:{}),...(context.workItemId?{work_item_id:context.workItemId}:{}),...(context.automationRunId?{automation_run_id:context.automationRunId}:{}),...(context.delegatedByTask?{parent_task_id:context.delegatedByTask}:{})}}),created,cid,userId,context.personalSource||null,context.personalSource||null]),...jobs.flatMap(j=>[statement(db,"INSERT INTO tasks(id,workspace_id,conversation_id,message_id,agent_id,requested_by,title,capability_id,agent_version,capability,input,status,waiting,effect,effect_status,attempt,revision,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,'none',0,0,?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)",[j.id,c.workspace_id,cid,mid,j.agent.id,userId,taskTitle(j,content),j.cap.id,j.agent.version,JSON.stringify(j.cap),JSON.stringify(j.input),j.initialState,j.approval?JSON.stringify(j.approval):null,j.cap.effect,created,created,mid]),statement(db,"INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,'created',?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=?)",[j.id,digest,j.initialState,JSON.stringify(j.approval||{message:'任务已入队，等待 Agent 领取'}),created,j.id])]),statement(db,"INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'message.created',?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)",['message-'+mid,c.workspace_id,cid,mid,created,mid]),...office.messageStatements(userId,c,mid,refs,jobs.map(j=>j.id),content)];
  if(context.personalSource)statements.push(statement(db,'INSERT INTO personal_commissions(source_message_id,task_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=?)',[context.personalSource,jobs[0].id,jobs[0].id]));
  if(context.prepareOnly)return statements;
  if(personalEnabled&&!context.automationRunId&&!context.delegatedByTask&&callsCompanion(c,content)){
   statements.push(...await companion.prepareCommission(userId,mid,content));
  }
  await db.batch(statements);
  const saved=await one(db,'SELECT * FROM messages WHERE conversation_id=? AND sender_id=? AND client_id=?',cid,userId,clientId);if(!saved)fail(404,'CONVERSATION_NOT_FOUND','会话已不可用');if(saved.fingerprint!==digest)fail(409,'IDEMPOTENCY_CONFLICT','消息标识冲突');return {message_id:saved.id,task_ids:parse(saved.metadata,{}).task_ids||[],deduplicated:saved.id!==mid};
 }
 async function snapshot(user,wid){const w=await workspaceFor(user.id,wid);const uid=user.id;const latest=await one(db,'SELECT COALESCE(MAX(seq),0) seq FROM changes WHERE workspace_id=?',w.id);const [users,cs,as,ts,installations]=await Promise.all([rows(db,"SELECT p.id,p.name,m.role,u.department,u.job_title,CASE WHEN u.avatar_data IS NOT NULL THEN '/api/users/'||p.id||'/avatar?v='||u.updated_at ELSE NULL END avatar_url FROM principals p JOIN workspace_members m ON m.user_id=p.id LEFT JOIN user_profiles u ON u.user_id=p.id WHERE m.workspace_id=?",w.id),rows(db,'SELECT c.*,cm.last_read_seq FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.workspace_id=? AND cm.principal_id=? ORDER BY c.created_at',w.id,uid),rows(db,`SELECT a.id,a.workspace_id,a.owner_id,a.agent_key,a.name,a.description,a.version,a.scope,a.enabled,a.runtime,a.last_seen_at,a.metadata,a.created_at,v.manifest,EXISTS(SELECT 1 FROM agent_studio_sessions ss WHERE ss.agent_id=a.id AND ss.template IS NOT NULL) is_shared_template,p.name provider,(SELECT mc.model_name FROM agent_model_configs mc WHERE mc.agent_id=a.id) model_name FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.version=a.version JOIN principals p ON p.id=a.owner_id WHERE a.workspace_id=? AND ${agentVisibilitySql} ORDER BY a.created_at`,w.id,uid,uid,uid),rows(db,'SELECT t.* FROM tasks t JOIN conversation_members cm ON cm.conversation_id=t.conversation_id WHERE t.workspace_id=? AND cm.principal_id=? ORDER BY t.created_at DESC LIMIT 200',w.id,uid),rows(db,'SELECT agent_id FROM installations WHERE user_id=?',uid)]);
  const chats=await Promise.all(cs.map(async c=>{const [members,messages,unread,taskCounts]=await Promise.all([rows(db,'SELECT principal_id FROM conversation_members WHERE conversation_id=?',c.id),rows(db,'SELECT * FROM (SELECT * FROM messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 150) ORDER BY seq',c.id),one(db,'SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND seq>? AND (sender_id IS NULL OR sender_id<>?)',c.id,c.last_read_seq,uid),one(db,"SELECT COUNT(*) total,SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) completed,SUM(CASE WHEN status NOT IN ('completed','failed','canceled') THEN 1 ELSE 0 END) open_count FROM tasks WHERE conversation_id=?",c.id)]);return {...c,task_counts:taskCounts,members:members.map(x=>x.principal_id),messages:messages.map(m=>({...m,metadata:parse(m.metadata,{})})),unread:unread.n};}));
  const tasks=await office.taskViews(ts,w.id,uid);
  const visibleGrants=await rows(db,'SELECT g.agent_id,g.conversation_id FROM agent_grants g JOIN agents a ON a.id=g.agent_id WHERE a.workspace_id=? AND (a.owner_id=? OR EXISTS(SELECT 1 FROM conversation_members cm WHERE cm.conversation_id=g.conversation_id AND cm.principal_id=?))',w.id,uid,uid);
  const accessible=new Set(as.map(a=>a.id));for(const c of chats)for(const m of c.messages)if(m.sender_id&&!accessible.has(m.sender_id)&&!users.some(u=>u.id===m.sender_id)){const p=await one(db,'SELECT id,name,kind FROM principals WHERE id=?',m.sender_id);if(p)users.push(p);}
  return {service_api_enabled:!!serviceApis,managed_llm_enabled:!!managedModels,personal_enabled:personalEnabled,task_counts:await one(db,"SELECT COUNT(*) total,SUM(CASE WHEN t.status LIKE 'waiting_%' OR t.status='paused' OR t.effect_status='unknown' THEN 1 ELSE 0 END) waiting FROM tasks t JOIN conversation_members cm ON cm.conversation_id=t.conversation_id WHERE t.workspace_id=? AND cm.principal_id=?",w.id,uid),user:await people.publicUser(uid),user_preferences:await people.preferences(uid),conversation_preferences:await people.conversationSettings(uid,w.id),bookmarked_messages:await people.bookmarkedIds(uid,w.id),workspace:w,role:users.find(u=>u.id===uid)?.role,users,conversations:chats,agents:as.map(a=>({...a,metadata:parse(a.metadata,{}),manifest:parse(a.manifest,{}),groups:visibleGrants.filter(g=>g.agent_id===a.id).map(g=>g.conversation_id)})),tasks,installations:installations.map(x=>x.agent_id),cursor:latest.seq,auth_mode:authMode,server_time:now()};
 }
 async function expireLeases(agentId=null){const stale=await rows(db,`SELECT * FROM tasks WHERE status='running' AND lease_expires_at<? ${agentId?'AND agent_id=?':''} LIMIT 30`,now(),...(agentId?[agentId]:[]));for(const t of stale){const unknown=t.effect==='external_write',state=unknown?'waiting_external':t.lease_failures>=2?'failed':'queued',key='lease-expired-'+t.attempt,waiting=unknown?JSON.stringify({reason:'执行连接中断，外部操作结果尚未确认。请核对业务系统，平台不会自动重试。',effect_unknown:true,assigned_to:[t.requested_by]}):null;await db.batch([statement(db,'UPDATE tasks SET status=?,effect_status=?,waiting=?,lease_failures=lease_failures+1,lease_hash=NULL,lease_expires_at=NULL,revision=revision+1,last_event_key=?,updated_at=? WHERE id=? AND revision=? AND status=\'running\' AND lease_expires_at<?',[state,unknown?'unknown':t.effect_status,waiting,key,now(),t.id,t.revision,now()]),statement(db,'INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)',[t.id,key,key,state,JSON.stringify({message:unknown?'外部效果不确定，等待核对':state==='failed'?'执行重试次数已用尽':'执行租约过期，任务重新入队'}),now(),t.id,key]),statement(db,'INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,\'task.updated\',?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)',[t.id+'-'+key,t.workspace_id,t.conversation_id,t.id,now(),t.id,key]),...office.taskEventStatements(t,unknown?'effect_unknown':state==='failed'?'failed':'progress',{message:unknown?'外部执行结果待核对':'执行重试次数已用尽'},key)]);}}
 async function claimTask(a,managedPrint=false){const printFilter=a.runtime==='pull'&&a.agent_key==='device.hp-office-printer'&&serviceApis?.print?(managedPrint?" AND t.capability_id='printer.print' ":" AND t.capability_id<>'printer.print' "):'';const stamp=now();const presence=statement(db,'UPDATE agents SET last_seen_at=? WHERE id=? AND enabled=1',[stamp,a.id]);await db.batch([presence,...(!a.last_seen_at||a.last_seen_at<stamp-60000?[changeStatement(db,{workspaceId:a.workspace_id,audienceUserId:a.scope==='private'?a.owner_id:null,type:'agent.presence',entityId:a.id})]:[])]);await expireLeases(a.id);const secret=token('lease'),digest=await hash(secret);const claimed=await rows(db,`UPDATE tasks SET status='running',attempt=attempt+1,revision=revision+1,lease_hash=?,lease_expires_at=?,updated_at=? WHERE id=(SELECT t.id FROM tasks t JOIN agents aa ON aa.id=t.agent_id WHERE t.agent_id=? AND t.status='queued' ${printFilter} AND EXISTS(SELECT 1 FROM workspace_members wm WHERE wm.workspace_id=t.workspace_id AND wm.user_id=t.requested_by) AND EXISTS(SELECT 1 FROM conversation_members cm WHERE cm.conversation_id=t.conversation_id AND cm.principal_id=t.requested_by) AND (aa.owner_id=t.requested_by OR aa.scope='team' OR ${memberGrantSql('aa','t.requested_by')} OR (aa.scope='groups' AND EXISTS(SELECT 1 FROM agent_grants g WHERE g.agent_id=aa.id AND g.conversation_id=t.conversation_id))) ORDER BY t.created_at LIMIT 1) AND status='queued' AND EXISTS(SELECT 1 FROM agents WHERE id=? AND enabled=1) AND NOT EXISTS(SELECT 1 FROM tasks WHERE agent_id=? AND status='running' AND lease_expires_at>?) RETURNING *`,digest,stamp+leaseMs,stamp,a.id,a.id,a.id,stamp);
  const t=claimed[0];if(!t)return null;await db.batch([statement(db,'INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) VALUES(?,?,?,?,?,?)',[t.id,'claim-'+t.attempt,'claim-'+t.attempt,'running',JSON.stringify({message:'Agent 已领取任务',attempt:t.attempt}),stamp]),changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:'task.updated',entityId:t.id})]);const signals=await rows(db,'SELECT id,payload,created_at FROM task_signals WHERE task_id=? ORDER BY created_at',t.id);const files=await rows(db,'SELECT f.id,f.name,f.current_version version,v.size,v.mime FROM task_files tf JOIN office_files f ON f.id=tf.file_id JOIN office_file_versions v ON v.file_id=f.id AND v.version=f.current_version WHERE tf.task_id=?',t.id);const sourceMessage=await one(db,'SELECT metadata FROM messages WHERE id=?',t.message_id);return {context:parse(sourceMessage?.metadata,{}).context||{},files,task_id:t.id,workspace_id:t.workspace_id,conversation_id:t.conversation_id,requester_id:t.requested_by,operation_id:t.id,capability_id:t.capability_id,agent_version:t.agent_version,capability:parse(t.capability),input:parse(t.input,{}),checkpoint:parse(t.checkpoint),signals:signals.map(s=>({...s,payload:parse(s.payload)})),attempt:t.attempt,lease_token:secret,lease_expires_at:t.lease_expires_at,heartbeat_interval_ms:Math.min(10000,Math.max(100,Math.floor(leaseMs/3)))};
 }
 async function heartbeat(a,data={}){await run(db,'UPDATE agents SET last_seen_at=? WHERE id=? AND enabled=1',now(),a.id);if(!data.task_id)return {ok:true};const digest=await hash(text(data.lease_token,'任务租约',120));const result=await run(db,"UPDATE tasks SET lease_expires_at=? WHERE id=? AND agent_id=? AND status='running' AND lease_hash=? AND lease_expires_at>?",now()+leaseMs,data.task_id,a.id,digest,now());if(!result.meta.changes)fail(409,'LEASE_LOST','任务已停止或租约失效');return {ok:true,lease_expires_at:now()+leaseMs};}
 async function reportEvent(a,data){const taskId=text(data.task_id,'任务 ID',100),eventId=text(data.event_id,'事件去重标识',100),type=text(data.type,'事件类型',40),payload=data.payload||{};if(!eventTypes.has(type)||typeof payload!=='object'||Array.isArray(payload))fail(400,'INVALID_EVENT','事件类型或内容不正确');const t=await one(db,'SELECT * FROM tasks WHERE id=? AND agent_id=?',taskId,a.id);if(!t)fail(404,'TASK_NOT_FOUND','任务不存在');const digest=await hash(stable({type,payload})),old=await one(db,'SELECT * FROM task_events WHERE task_id=? AND event_key=?',t.id,eventId);if(old){if(old.fingerprint!==digest)fail(409,'EVENT_CONFLICT','同一事件标识对应了不同内容');return {ok:true,deduplicated:true};}
  if(t.status!=='running'||t.lease_expires_at<=now()||t.lease_hash!==await hash(String(data.lease_token||'')))fail(409,'LEASE_LOST','任务已停止或租约失效');let state='running',output=t.output,progress=t.progress,checkpoint=t.checkpoint,waiting=t.waiting,error=t.error,effect=t.effect_status;
  if(JSON.stringify(payload).length>60000)fail(413,'EVENT_TOO_LARGE','单条事件内容过大');if(payload.message!==undefined)text(payload.message,'状态说明',2000,false);
  if(type==='progress'){if(payload.percent!==undefined&&(!Number.isFinite(payload.percent)||payload.percent<0||payload.percent>100))fail(400,'INVALID_PROGRESS','进度需要在 0 到 100 之间');progress=JSON.stringify(payload);}
  if(type==='checkpoint')checkpoint=JSON.stringify(payload);
  if(type==='completed'){validate(parse(t.capability).output_schema,payload.output,'任务输出');state='completed';output=JSON.stringify(payload.output);effect=t.effect==='external_write'?'reported_confirmed':effect;}
  if(type==='failed'){state='failed';error=String(payload.message||'Agent 返回执行失败').slice(0,2000);if(payload.output!==undefined){validate(parse(t.capability).output_schema,payload.output,'失败任务输出');output=JSON.stringify(payload.output);}}
  if(type.startsWith('waiting_')){state=type;const assigned=Array.isArray(payload.assigned_to)&&payload.assigned_to.length?payload.assigned_to:[t.requested_by];if(assigned.length>20)fail(400,'ASSIGNEE_LIMIT','等待处理人过多');for(const uid of assigned){if(!await one(db,"SELECT 1 FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id WHERE cm.conversation_id=? AND cm.principal_id=? AND p.kind='human'",t.conversation_id,uid))fail(400,'ASSIGNEE_INVALID','等待处理人需要是当前会话的人类成员');}waiting=JSON.stringify({...payload,assigned_to:assigned});}
  if(type==='effect_unknown'){state='waiting_external';effect='unknown';waiting=JSON.stringify({reason:payload.message||'外部执行结果不确定，需要核对',effect_unknown:true,assigned_to:[t.requested_by]});}
  const terminal=state!=='running',stamp=now();const guard='EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)';
  const statements=[statement(db,'UPDATE tasks SET status=?,output=?,progress=?,checkpoint=?,waiting=?,error=?,effect_status=?,revision=revision+1,last_event_key=?,lease_hash=?,lease_expires_at=?,updated_at=? WHERE id=? AND revision=? AND status=\'running\' AND lease_hash=? AND lease_expires_at>?',[state,output,progress,checkpoint,waiting,error,effect,eventId,terminal?null:t.lease_hash,terminal?null:stamp+leaseMs,stamp,t.id,t.revision,t.lease_hash,stamp]),statement(db,`INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,?,?,? WHERE ${guard}`,[t.id,eventId,digest,type,JSON.stringify(payload),stamp,t.id,eventId]),statement(db,`INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,?, ?,? WHERE ${guard}`,[t.id+'-'+eventId,t.workspace_id,t.conversation_id,['completed','failed'].includes(type)?'task.'+type:type.startsWith('waiting_')?'task.waiting':'task.updated',t.id,stamp,t.id,eventId])];
  statements.push(...office.taskEventStatements(t,type,payload,eventId));
  if(a.handler_key===petKey&&type==='waiting_approval'&&payload.content){
   statements.push(statement(db,`INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text',?,? WHERE ${guard}`,
    ['draft-'+t.id+'-'+eventId,t.conversation_id,a.id,payload.content,JSON.stringify({private_draft:t.id}),stamp,t.id,eventId]));
  }
  if(type==='completed'||type==='message'||type==='failed'&&payload.output!==undefined){const out=payload.output;const message=type==='message'?text(payload.message,'Agent 消息',12000):String(out?.message||out?.summary||'任务已完成，点击查看结果。').slice(0,12000);statements.push(statement(db,`INSERT OR IGNORE INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?, ?,?,? WHERE ${guard}`,['msg-'+t.id+'-'+eventId,t.conversation_id,a.id,message,type==='completed'?'task_output':'text',JSON.stringify({...(a.handler_key===petKey&&out?.sources?{sources:out.sources}:{}),task_id:t.id,artifact_task_id:type!=='message'?t.id:null}),stamp,t.id,eventId]));}
  const result=await db.batch(statements);if(!result[0].meta.changes){const same=await one(db,'SELECT fingerprint FROM task_events WHERE task_id=? AND event_key=?',t.id,eventId);if(same?.fingerprint===digest)return {ok:true,deduplicated:true};fail(409,'CONCURRENT_EVENT','任务状态已变化，请读取最新状态');}return {ok:true,status:state};
 }
 async function controlTask(userId,taskId,action,data={}){const t=await one(db,'SELECT * FROM tasks WHERE id=?',taskId);if(!t)fail(404,'TASK_NOT_FOUND','任务不存在');const c=await conversation(t.conversation_id,userId),m=await member(c.workspace_id,userId);if(t.requested_by!==userId&&!['owner','admin'].includes(m.role))fail(403,'TASK_CONTROL_DENIED','只有发起者或管理员可以管理任务');if(['completed','failed','canceled'].includes(t.status))fail(409,'TASK_FINISHED','任务已结束');let state=t.status,effect=t.effect_status,waiting=t.waiting;if(action==='cancel'){state='canceled';if(t.status==='running'&&t.effect==='external_write')effect='unknown';}else if(action==='pause'){if(!['running','queued'].includes(t.status))fail(409,'INVALID_STATE','当前状态不能暂停');state='paused';if(t.status==='running'&&t.effect==='external_write')effect='unknown';}else if(action==='resume'){if(t.status!=='paused')fail(409,'INVALID_STATE','当前状态不能继续');if(effect==='unknown')fail(409,'EFFECT_UNKNOWN','外部执行结果不确定，不能直接重试');state='queued';}else fail(400,'INVALID_ACTION','操作不受支持');const key=id('control');const result=await db.batch([statement(db,'UPDATE tasks SET status=?,effect_status=?,lease_hash=NULL,lease_expires_at=NULL,revision=revision+1,last_event_key=?,updated_at=? WHERE id=? AND revision=?',[state,effect,key,now(),t.id,t.revision]),statement(db,'INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)',[t.id,key,key,state,JSON.stringify({message:action==='cancel'?'任务已取消':action==='pause'?'任务已暂停':'任务重新入队',by:userId}),now(),t.id,key]),changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:'task.updated',entityId:t.id}),...(effect==='unknown'?office.taskEventStatements(t,'effect_unknown',{message:'任务已停止，外部操作结果仍需核对'},key):[])]);if(!result[0].meta.changes)fail(409,'CONCURRENT_EVENT','任务状态已更新，请重试');return {ok:true,status:state,effect_status:effect};}
 async function signalTask(userId,taskId,data){
  const t=await one(db,'SELECT * FROM tasks WHERE id=?',taskId);
  if(!t)fail(404,'TASK_NOT_FOUND','任务不存在');
  await conversation(t.conversation_id,userId);
  const signalId=text(data.signal_id,'信号标识',100),fields=data.payload??{};
  const decision=data.decision,explicit=decision!==undefined;
  if(explicit&&!['approved','rejected'].includes(decision))fail(400,'DECISION','请选择批准或拒绝');
  const comment=explicit?text(data.comment??fields.comment??'','审批备注',1000,false):'';
  const payload=JSON.stringify(explicit?{...fields,approved:decision==='approved',decision,comment}:fields);
  const old=await one(db,'SELECT * FROM task_signals WHERE id=?',signalId);
  if(old){if(old.task_id!==t.id||old.user_id!==userId||old.payload!==payload)fail(409,'SIGNAL_CONFLICT','提交内容已变化，请重新打开任务');return {ok:true,deduplicated:true};}
  if(t.agent_id==='pet_'+userId&&t.status==='waiting_approval'&&decision!=='rejected')fail(409,'PRIVATE_REVIEW','请打开悬浮小智，核对内容后确认');
  const wait=parse(t.waiting,{});
  if(!t.status.startsWith('waiting_')||(explicit&&t.status!=='waiting_approval')||(data.revision!==undefined&&data.revision!==t.revision))fail(409,'INVALID_STATE','任务已变化，请重新打开后处理');
  if(wait.effect_unknown||t.effect_status==='unknown')fail(409,'EFFECT_UNKNOWN','请先核对外部效果，不能自动重试');
  if(!wait.assigned_to?.includes(userId))fail(403,'SIGNAL_DENIED','你不是该等待步骤的处理人');
  const rejected=decision==='rejected',state=rejected?'canceled':'queued';
  const approvedFields={...fields};
  if(explicit){
   for(const [name,value] of Object.entries({decision,comment,approved:decision==='approved'})){
    if(wait.schema?.properties?.[name])approvedFields[name]=value;else delete approvedFields[name];
   }
  }
  if(wait.schema&&!rejected)validate(wait.schema,explicit?approvedFields:fields,'补充信息');
  const key='signal-'+signalId,stamp=now(),guard='EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)';
  const message=(rejected?'已拒绝执行':explicit?'已批准，Agent 正在继续处理':'已提交，Agent 正在继续处理')+(comment?' · '+comment:'');
  const record={message,signal_id:signalId,...(explicit?{decision,comment,by:userId}:{})};
  const result=await db.batch([
   statement(db,"UPDATE tasks SET status=?,waiting=NULL,progress=?,revision=revision+1,last_event_key=?,updated_at=? WHERE id=? AND revision=? AND status LIKE 'waiting_%'",[state,rejected?JSON.stringify(record):t.progress,key,stamp,t.id,t.revision]),
   statement(db,'INSERT INTO task_signals(id,task_id,user_id,payload,created_at) SELECT ?,?,?,?,? WHERE '+guard,[signalId,t.id,userId,payload,stamp,t.id,key]),
   statement(db,'INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,?,?,? WHERE '+guard,[t.id,key,key,state,JSON.stringify(record),stamp,t.id,key]),
   ...(rejected?[statement(db,"INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text',?,? WHERE "+guard,[id('msg'),t.conversation_id,userId,message,JSON.stringify({task_id:t.id}),stamp,t.id,key])]:[]),
   changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:'task.updated',entityId:t.id}),...office.signalStatements(t,key)
  ]);
  if(!result[0].meta.changes)fail(409,'CONCURRENT_EVENT','任务状态已更新，请重试');
  return {ok:true,status:state};
 }
 Object.assign(services,{executeDataTool:agentTools.execute,officePump:office.pump,workspaceFor,sharingGroups,validateSharing,getSharing,grantStatements,canUse,member,conversation,visibleAgent,ensureWorkspace,createWorkspace,externalIdentity,registerAgent,createConversation,addMembers,sendMessage,snapshot,agentAuth,claimTask,heartbeat,reportEvent,controlTask,signalTask,expireLeases});
 // Runtime and HTTP handlers are attached below; business capability code never lives here.
 return {services,fetch:request=>handleRequest(request)};

 async function handleRequest(request){try{return await route(request);}catch(e){if(e instanceof ApiError)return json({error:{code:e.code,message:e.message,details:e.details}},e.status);console.error('Platform request failed',e?.message);return json({error:{code:'INTERNAL_ERROR',message:'服务暂时无法处理请求'}},500);}}
 async function route(request){const url=new URL(request.url),path=url.pathname;if(path==='/api/health')return json({ok:true,version:'0.3.0'});if(path==='/api/session'){const user=await authenticateUser(request);return json({authenticated:!!user,user:user?{id:user.id,name:user.name}:null,auth_mode:authMode});}return routeAuthenticated(request,url);}
 async function routeAuthenticated(request,url){const p=url.pathname,method=request.method;
  if(p.startsWith('/api/agent/')){const a=await agentAuth(request);
   if(p==='/api/agent/printer/read'&&method==='POST'){
    if(!serviceApis)fail(503,'SERVICE_HOST','此部署未启用 Windows 打印查询');
    const {reading}=await body(request);
    return json(await serviceApis.printerReading(services,a,reading,request.signal));
   }
   const tool=await agentTools.agentRoute(a,request,url);if(tool)return tool;const delegated=await collaboration.agentRoute(a,request,url);if(delegated)return delegated;const extra=await office.agentRoute(a,request,url);if(extra)return extra;if(method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请使用 POST');if(p==='/api/agent/poll'){await collaboration.sync(a);return json({job:await claimTask(a)});}if(p==='/api/agent/heartbeat')return json(await heartbeat(a,await body(request)));if(p==='/api/agent/events')return json(await reportEvent(a,await body(request)));fail(404,'NOT_FOUND','Agent 接口不存在');}
  const user=await getUser(request);if(method!=='GET')requireWrite(request);if(p==='/api/voice/status'&&method==='GET')return voiceService?voiceService.status():json({enabled:false,ready:false,reason:'此运行环境尚未配置语音识别',maxSeconds:60});if(p==='/api/voice/transcriptions'&&method==='POST'){if(!voiceService)fail(503,'VOICE_UNAVAILABLE','此运行环境尚未配置语音识别');return voiceService.transcribe(request,user);}if(personalEnabled&&p.startsWith('/api/personal')){const response=await companion.route(request,url,user);if(response)return response;}const personRoute=await people.route(request,url,user);if(personRoute)return personRoute;const extra=await office.route(request,url,user);if(extra)return extra;
  if(p.startsWith('/api/service-agents/')){if(!serviceApis)fail(503,'SERVICE_HOST','此部署未启用服务接口接入');return serviceApis.route(services,user,request,url);}
  if(p.startsWith('/api/agent-studio/')){if(!studio)fail(503,'STUDIO_UNAVAILABLE','此部署未启用Agent 定制，请联系管理员');return studio.route(services,user,request,url);}
  if(p==='/api/bootstrap'&&method==='GET')return json(await snapshot(user,url.searchParams.get('workspace_id')));
  if(p==='/api/events'&&method==='GET')return eventStream(request,user,url);
  if(p==='/api/conversations'&&method==='POST'){const d=await body(request),w=await workspaceFor(user.id,d.workspace_id);return json(await createConversation(user.id,w.id,d),201);}
  const groupAction=p.match(/^\/api\/conversations\/([^/]+)\/(leave|disband)$/);
  if(groupAction&&method==='POST')return json(await removeGroup(user.id,groupAction[1],groupAction[2]==='disband'));
  let match=p.match(/^\/api\/conversations\/([^/]+)\/(messages|members|read)$/);
  if(match){const [,cid,action]=match;if(action==='messages'&&method==='POST')return json(await sendMessage(user.id,cid,await body(request)),201);if(action==='messages'&&method==='GET'){await conversation(cid,user.id);const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);return json({messages:(await rows(db,'SELECT * FROM messages WHERE conversation_id=? AND seq<? ORDER BY seq DESC LIMIT 100',cid,before)).reverse()});}if(action==='members'&&method==='POST')return json(await addMembers(user.id,cid,(await body(request)).members));if(action==='read'&&method==='POST'){await conversation(cid,user.id);await run(db,'UPDATE conversation_members SET last_read_seq=MAX(last_read_seq,(SELECT COALESCE(MAX(seq),0) FROM messages WHERE conversation_id=?)) WHERE conversation_id=? AND principal_id=?',cid,cid,user.id);return json({ok:true});}}
  if(['/api/agents/test-model','/api/agents/list-models','/api/agents/model-public-key'].includes(p)||/^\/api\/agents\/[^/]+\/(model-config|model-examples)$/.test(p)){
   if(!managedModels)fail(503,'MANAGED_LLM_UNAVAILABLE','请在智物 Node 开发服务中使用托管模型');
   const response=await managedModels.route(services,user,request,url);if(response)return response;
  }
  if(p==='/api/agents/validate'&&method==='POST')return json({manifest:normalizeManifest((await body(request)).manifest)});
  if(p==='/api/agents'&&method==='POST'){const d=await body(request),w=await workspaceFor(user.id,d.workspace_id);if(Object.hasOwn(d,'llm_config')){if(!managedModels)fail(503,'MANAGED_LLM_UNAVAILABLE','此运行环境未启用大模型托管');return json(await managedModels.create(services,user.id,w.id,d),201);}return json(await registerAgent(user.id,w.id,d.manifest,{scope:d.scope??'private',groups:d.groups??[],member_ids:d.member_ids??[]}),201);}
  if(p==='/api/workspaces'&&method==='GET')return json({workspaces:await rows(db,`SELECT w.id,w.name,w.channel_tag,m.role,(SELECT COUNT(*) FROM workspace_members x WHERE x.workspace_id=w.id) member_count,(SELECT COUNT(*) FROM agents a WHERE a.workspace_id=w.id AND ${agentVisibilitySql}) agent_count FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at`,user.id,user.id,user.id,user.id)});
  if(p==='/api/workspaces'&&method==='POST'){
   const d=await body(request),label=text(d.name,'频道名称与编号',67);
   const match=/^(.+?)(#[0-9]{6})$/u.exec(label);
   if(!match)fail(400,'CHANNEL_TAG_REQUIRED','请填写频道名称和六位编号，例如 研发组#035218。');
   return json({workspace:await createWorkspace(user.id,match[1].trim(),{channelTag:match[2]})},201);
  }
  match=p.match(/^\/api\/agents\/([^/]+)\/(versions|sharing|install|enabled|token)$/);
  if(match){const [,aid,action]=match,a=await one(db,'SELECT * FROM agents WHERE id=?',aid);if(!a)fail(404,'AGENT_NOT_FOUND','Agent 不存在');await member(a.workspace_id,user.id);if(action==='install'&&method==='POST'){await visibleAgent(aid,user.id,a.workspace_id);await run(db,'INSERT OR IGNORE INTO installations(user_id,agent_id) VALUES(?,?)',user.id,aid);return json({ok:true});}if(a.owner_id!==user.id)fail(403,'AGENT_OWNER_REQUIRED','只有维护者可以修改 Agent');if(a.handler_key===petKey&&method==='POST')fail(403,'MANAGED_AGENT','小智由私人空间管理');if(action==='versions'&&method==='POST'&&a.runtime==='service_api')fail(409,'SERVICE_CONFIG','请从服务连接中维护此 Agent');if(action==='versions'&&method==='POST'&&a.runtime==='studio')fail(409,'STUDIO_VERSION','此能力版本由Agent 定制管理');if(action==='token'&&method==='POST'){if(a.runtime!=='pull')fail(409,'MANAGED_AGENT','内置参考 Agent 不使用外部凭证');const secret=token('zw_agent');await run(db,'UPDATE agents SET token_hash=?,last_seen_at=NULL WHERE id=?',await hash(secret),aid);return json({token:secret,token_once:true});}if(action==='enabled'&&method==='POST'){const d=await body(request);await db.batch([statement(db,'UPDATE agents SET enabled=? WHERE id=?',[d.enabled?1:0,aid]),changeStatement(db,{workspaceId:a.workspace_id,audienceUserId:a.scope==='private'?user.id:null,type:'agent.updated',entityId:aid})]);return json({ok:true});}if(action==='sharing'&&method==='GET'){const {scope,groups,member_ids}=await getSharing(a);return json({scope,groups,...(scope==='members'?{member_ids}:{})});}if(action==='sharing'&&method==='POST'){const d=await body(request),sharing=await validateSharing(user.id,a.workspace_id,d);await db.batch([statement(db,'UPDATE agents SET scope=? WHERE id=?',[d.scope,aid]),...grantStatements(aid,sharing,true),changeStatement(db,{workspaceId:a.workspace_id,type:'agent.updated',entityId:aid})]);return json({ok:true});}if(action==='versions'&&method==='POST'){if(a.runtime==='managed_llm')fail(409,'MODEL_CONFIG_REQUIRED','请通过模型配置更新能力');const d=await body(request),manifest=normalizeManifest(d.manifest);if(manifest.agent_key!==a.agent_key||manifest.name!==a.name)fail(400,'IDENTITY_IMMUTABLE','更新版本不能改变 Agent key 和名称');if(await one(db,'SELECT 1 FROM agent_versions WHERE agent_id=? AND version=?',aid,manifest.version))fail(409,'VERSION_EXISTS','已发布版本不可覆盖');await db.batch([statement(db,'INSERT INTO agent_versions(agent_id,version,manifest,created_at) VALUES(?,?,?,?)',[aid,manifest.version,JSON.stringify(manifest),now()]),statement(db,'UPDATE agents SET version=?,description=?,metadata=? WHERE id=?',[manifest.version,manifest.description,JSON.stringify(manifest.metadata),aid]),changeStatement(db,{workspaceId:a.workspace_id,audienceUserId:a.scope==='private'?user.id:null,type:'agent.updated',entityId:aid})]);return json({ok:true,version:manifest.version});}}
  match=p.match(/^\/api\/tasks\/([^/]+)\/(control|signals)$/);if(match&&method==='POST'){const d=await body(request);return json(match[2]==='control'?await controlTask(user.id,match[1],d.action,d):await signalTask(user.id,match[1],d));}
  if(p==='/api/invitations'&&method==='POST'){const d=await body(request),w=await workspaceFor(user.id,d.workspace_id);await member(w.id,user.id,true);if(w.id.startsWith('ps_'))fail(403,'PERSONAL_SPACE','私人空间仅限本人');const secret=token('zw_invite');await run(db,'INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at,uses,max_uses,created_at) VALUES(?,?,?,?,0,?,?)',await hash(secret),w.id,user.id,now()+7*86400000,Math.min(50,Math.max(1,Number(d.max_uses)||10)),now());return json({code:w.channel_tag+' '+secret,channel_tag:w.channel_tag,expires_at:now()+7*86400000,workspace_name:w.name},201);}
  if(p==='/api/workspaces/join'&&method==='POST'){const d=await body(request);return json(await joinWorkspace(user.id,text(d.code,'邀请码',120)));}
  fail(404,'NOT_FOUND','接口不存在');
 }
 async function joinWorkspace(uid,code){
  const parts=/^(#[0-9]{6})\s+(\S+)$/u.exec(code);
  if(!parts)fail(400,'CHANNEL_TAG_REQUIRED','请在邀请码前填写 # 和六位频道编号，再输入一个空格。');
  const digest=await hash(parts[2]),stamp=now();
  const invite=await one(db,`SELECT i.workspace_id,w.channel_tag FROM invitations i
    JOIN workspaces w ON w.id=i.workspace_id
    WHERE i.token_hash=? AND i.expires_at>? AND i.uses<i.max_uses`,digest,stamp);
  if(!invite)fail(400,'INVITATION_INVALID','邀请码无效、过期或次数已用尽');
  if(invite.channel_tag!==parts[1])fail(400,'CHANNEL_TAG_MISMATCH','频道编号与邀请码不匹配，请向邀请人核对。');
  const wid=invite.workspace_id,claim=id('invite_claim');
  const joined=()=>one(db,'SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?',wid,uid);
  if(await joined())return {workspace_id:wid};
  const claimed='EXISTS(SELECT 1 FROM invitations WHERE token_hash=? AND last_claim_key=?)';
  const result=await db.batch([
   statement(db,`UPDATE invitations SET uses=uses+1,last_claim_key=? WHERE token_hash=? AND expires_at>? AND uses<max_uses
    AND NOT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?)`,[claim,digest,now(),wid,uid]),
   statement(db,`INSERT INTO workspace_members(workspace_id,user_id,role,created_at) SELECT ?,?,'member',? WHERE ${claimed}`,[wid,uid,stamp,digest,claim]),
   statement(db,`INSERT OR IGNORE INTO conversation_members(conversation_id,principal_id,last_read_seq,created_at)
    SELECT c.id,?,0,? FROM conversations c WHERE c.disbanded_at IS NULL AND c.id=(
      SELECT id FROM conversations WHERE workspace_id=? AND kind='group' ORDER BY created_at,rowid LIMIT 1
    ) AND ${claimed}`,[uid,stamp,wid,digest,claim]),
   statement(db,`INSERT INTO changes(id,workspace_id,type,entity_id,created_at) SELECT ?,?,'workspace.member',?,? WHERE ${claimed}`,[claim,wid,uid,stamp,digest,claim])
  ]);
  if(!result[0].meta.changes&&!await joined())fail(409,'INVITATION_EXHAUSTED','邀请码已用尽');
  return {workspace_id:wid};
 }
 async function eventStream(request,user,url){
  const w=await workspaceFor(user.id,url.searchParams.get('workspace_id'));
  let cursor=Math.max(0,Number(request.headers.get('last-event-id')||url.searchParams.get('cursor')||0)),closed=false,timer,deadline;
  const encoder=new TextEncoder();
  const stream=new ReadableStream({start(controller){
   function close(){if(closed)return;closed=true;clearTimeout(timer);clearTimeout(deadline);try{controller.close();}catch{}}
   const send=value=>{if(!closed)controller.enqueue(encoder.encode(value));};
   send('retry: 1500\nevent: ready\ndata: {}\n\n');
   const tick=async()=>{if(closed)return;try{
    if(!await one(db,'SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?',w.id,user.id)){close();return;}
    const liveUser=await authenticateUser(request);if(!liveUser||liveUser.id!==user.id){send('event: auth-required\ndata: {}\n\n');close();return;}
    const events=await rows(db,`SELECT e.seq,e.type,e.entity_id FROM changes e WHERE e.workspace_id=? AND e.seq>? AND (e.audience_user_id IS NULL OR e.audience_user_id=?) AND (e.conversation_id IS NULL OR EXISTS(SELECT 1 FROM conversation_members m WHERE m.conversation_id=e.conversation_id AND m.principal_id=?)) ORDER BY e.seq LIMIT 100`,w.id,cursor,user.id,user.id);
    for(const e of events){cursor=e.seq;send(`id: ${e.seq}\nevent: change\ndata: ${JSON.stringify(e)}\n\n`);}
    send(': keepalive\n\n');if(!closed)timer=setTimeout(tick,1000);
   }catch{close();}};
   deadline=setTimeout(()=>{send('event: renew\ndata: {}\n\n');close();},25000);request.signal.addEventListener('abort',close,{once:true});tick();
  },cancel(){closed=true;clearTimeout(timer);clearTimeout(deadline);}});
  return new Response(stream,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
 }
}
