import {fail,text,hash,now,one,rows,parse,stable,body,json,statement,changeStatement,run,readBytes} from './util.mjs';
import {MAX_FILE_SIZE} from './office.mjs';
import {validate,writeDataTools} from './contracts.mjs';

const object=properties=>({type:'object',properties,additionalProperties:false});
const string={type:'string',minLength:1,maxLength:100};
const fileIds={type:'array',minItems:1,maxItems:8,uniqueItems:true,items:string};
const schemas={
 'conversation.read':object({limit:{type:'integer',minimum:1,maximum:200},since:{type:'integer',minimum:0}}),
 'files.search':object({query:{type:'string',maxLength:200}}),
 'files.read':{...object({file_id:string}),required:['file_id']},
 'files.create':{...object({name:{type:'string',minLength:1,maxLength:140,pattern:'^[^/\\\\\r\n]+\\.(md|txt)$'},content:{type:'string',minLength:1,maxLength:30000}}),required:['name','content']},
 'knowledge.index':{...object({file_ids:fileIds}),required:['file_ids']},
 'knowledge.search':{...object({query:{type:'string',minLength:1,maxLength:400}}),required:['query']},
 'work_items.read':object({}),
 'work_items.create':{...object({title:{type:'string',minLength:1,maxLength:100},goal:{type:'string',minLength:1,maxLength:6000},acceptance:{type:'array',maxItems:30,items:{type:'string',minLength:1,maxLength:300}}}),required:['title','goal','acceptance']}
};

// All tools are scoped to the executing task's group and original requester.
export function createAgentTools({db,services,office,fileStore}){
 async function privateContext(t){const c=await one(db,'SELECT kind FROM conversations WHERE id=?',t.conversation_id);return c?.kind==='direct'&&(await one(db,"SELECT COUNT(*) n FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id WHERE cm.conversation_id=? AND p.kind='human'",t.conversation_id)).n===1;}
 async function authorize(a,d){
  const t=await one(db,'SELECT * FROM tasks WHERE id=? AND agent_id=? AND workspace_id=?',text(d.task_id,'任务 ID',100),a.id,a.workspace_id);
  if(!t||t.status!=='running'||t.lease_expires_at<=now()||t.lease_hash!==await hash(String(d.lease_token||'')))fail(409,'LEASE_LOST','任务已停止或租约失效');
  if(!parse(t.capability,{}).data_tools?.includes(d.tool))fail(403,'DATA_TOOL_DENIED','当前能力没有此数据工具授权');
  if(writeDataTools.includes(d.tool)&&t.effect==='read')fail(403,'DATA_TOOL_DENIED','只读能力不能写入');
  const c=await services.conversation(t.conversation_id,t.requested_by);await services.canUse(a,c,t.requested_by);
  if(!await one(db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',c.id,a.id))fail(403,'AGENT_NOT_IN_CONVERSATION','Agent 已不在任务群聊');
  return t;
 }
 async function sharedFile(t,fid){
  const f=await office.asset('file',fid,t.requested_by);
  if(f.workspace_id!==t.workspace_id||!await office.contextAsset(f,'file',t.conversation_id)&&!(f.scope==='private'&&f.owner_id===t.requested_by&&await privateContext(t)))fail(403,'FILE_SCOPE_DENIED','文件未共享到当前任务群聊');
  return f;
 }
 async function readText(t,fid){
  const f=await sharedFile(t,fid),v=await one(db,'SELECT * FROM office_file_versions WHERE file_id=? AND version=?',f.id,f.current_version);
  if(!v||v.size>256*1024||!['text/plain','text/markdown','text/csv','application/json'].includes(v.mime))fail(422,'TEXT_FILE_REQUIRED','首版支持 256 KB 内的 UTF-8 TXT、Markdown、CSV 和 JSON 文件；请转换后再试');
  if(!fileStore)fail(503,'FILE_STORAGE_UNAVAILABLE','文件存储尚未配置');
  const bytes=await fileStore.get(v.storage_key);if(!bytes)fail(404,'FILE_CONTENT_NOT_FOUND','文件内容未找到');
  let content;try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail(422,'TEXT_ENCODING_REQUIRED','请将文件转换为 UTF-8 文本后重试');}
  if(content.includes('\0'))fail(422,'TEXT_FILE_REQUIRED','不能将二进制内容作为文本读取');
  return {id:f.id,name:f.name,version:f.current_version,content:content.slice(0,60000),truncated:content.length>60000};
 }
 async function conversationRead(t,args){
  // Delegated tasks summarize discussion before the original request, not their own dispatch messages.
  let root=t;
  const parent=await one(db,'SELECT p.* FROM delegated_task_links l JOIN tasks p ON p.id=l.parent_task_id WHERE l.child_task_id=?',t.id);
  if(parent&&parent.conversation_id===t.conversation_id)root=parent;
  const source=await one(db,'SELECT seq FROM messages WHERE id=?',root.message_id),limit=args.limit||100;
  const found=await rows(db,"SELECT m.id,m.text,m.created_at,p.name sender_name,m.kind FROM messages m LEFT JOIN principals p ON p.id=m.sender_id WHERE m.conversation_id=? AND m.seq<? AND m.created_at>=? AND m.kind IN ('text','task_output') ORDER BY m.seq DESC LIMIT ?",t.conversation_id,source?.seq||0,args.since||0,limit+1);
  const messages=found.slice(0,limit).reverse().map(m=>({...m,text:m.text.slice(0,1400)}));let used=0;
  const bounded=[];for(const m of messages.reverse()){used+=JSON.stringify(m).length;if(used>28000)break;bounded.push(m);}
  return {conversation_id:t.conversation_id,messages:bounded.reverse(),truncated:found.length>limit||bounded.length<messages.length,as_of:root.created_at};
 }
 async function fileSearch(t,args){
  const list=await rows(db,"SELECT f.id,f.name,f.current_version version,v.mime,v.size FROM office_files f JOIN office_file_versions v ON v.file_id=f.id AND v.version=f.current_version WHERE f.workspace_id=? AND (f.scope='team' OR (f.scope='groups' AND EXISTS(SELECT 1 FROM office_grants g WHERE g.kind='file' AND g.entity_id=f.id AND g.conversation_id=?)) OR (?=1 AND f.scope='private' AND f.owner_id=?)) AND INSTR(LOWER(f.name),LOWER(?))>0 ORDER BY f.updated_at DESC LIMIT 31",t.workspace_id,t.conversation_id,await privateContext(t)?1:0,t.requested_by,args.query||'');
  return {files:list.slice(0,30),truncated:list.length>30};
 }
 async function searchKnowledge(t,args){
  const docs=await rows(db,"SELECT k.*,f.name FROM knowledge_documents k JOIN office_files f ON f.id=k.file_id AND f.current_version=k.version WHERE k.workspace_id=? AND k.conversation_id=? AND (f.scope='team' OR (f.scope='groups' AND EXISTS(SELECT 1 FROM office_grants g WHERE g.kind='file' AND g.entity_id=f.id AND g.conversation_id=?)) OR (?=1 AND f.scope='private' AND f.owner_id=?)) ORDER BY k.updated_at DESC LIMIT 201",t.workspace_id,t.conversation_id,t.conversation_id,await privateContext(t)?1:0,t.requested_by);
  const terms=[...new Set((args.query.toLowerCase().match(/[a-z0-9_-]{2,32}|[\u3400-\u9fff]{2,}/g)||[]).flatMap(v=>/[\u3400-\u9fff]/.test(v)?Array.from({length:v.length-1},(_,i)=>v.slice(i,i+2)):v))].slice(0,40);
  const matches=[];
  for(const doc of docs.slice(0,200))for(let start=0;start<doc.content.length;start+=1000){const chunk=doc.content.slice(start,start+1200),lower=(doc.name+' '+chunk).toLowerCase(),score=terms.reduce((n,term)=>n+(lower.includes(term)?1:0),0);if(score)matches.push({file_id:doc.file_id,name:doc.name,version:doc.version,excerpt:chunk,offset:start,score});}
  matches.sort((a,b)=>b.score-a.score||a.file_id.localeCompare(b.file_id)||a.offset-b.offset);
  return {matches:matches.slice(0,6),indexed_documents:Math.min(200,docs.length),truncated:docs.length>200};
 }
 async function readWorks(t){
  const works=await rows(db,'SELECT id,title,goal,status,assignee_id,due_at,acceptance FROM work_items WHERE conversation_id=? ORDER BY updated_at DESC LIMIT 41',t.conversation_id);
  for(const w of works.slice(0,20)){w.goal=w.goal.slice(0,800);w.acceptance=parse(w.acceptance,[]);w.tasks=await rows(db,'SELECT t.id,t.title,t.status,t.error FROM work_item_tasks l JOIN tasks t ON t.id=l.task_id WHERE l.work_item_id=? ORDER BY t.created_at DESC LIMIT 12',w.id);for(const task of w.tasks)task.error=task.error?.slice(0,200)||null;}
  let size=0;const bounded=works.slice(0,20).filter(w=>(size+=JSON.stringify(w).length)<=38000);
  return {work_items:bounded,truncated:works.length>bounded.length,checked_at:now()};
 }
 async function write(t,tool,args,key,fingerprint){
  const old=await one(db,'SELECT * FROM agent_tool_actions WHERE task_id=? AND action_key=?',t.id,key);
  if(old?.fingerprint&&old.fingerprint!==fingerprint)fail(409,'TOOL_ACTION_CONFLICT','相同操作标识不能用于不同内容');
  if(old&&!parse(old.result)?.pending)return {...parse(old.result),deduplicated:true};
  if(old?.created_at>now()-15000)fail(409,'TOOL_ACTION_IN_PROGRESS','同一步工具操作正在处理，请重试相同标识');
  if(!old&&(await one(db,'SELECT COUNT(*) n FROM agent_tool_actions WHERE task_id=?',t.id)).n>=16)fail(400,'TOOL_ACTION_LIMIT','单个任务最多 16 个写入操作');
  const stamp=now(),leaseGuard="EXISTS(SELECT 1 FROM tasks WHERE id=? AND status='running' AND lease_hash=? AND lease_expires_at>?)";
  const claimed=old?await run(db,`UPDATE agent_tool_actions SET created_at=? WHERE task_id=? AND action_key=? AND fingerprint=? AND created_at<=? AND json_extract(result,'$.pending')=1 AND ${leaseGuard}`,stamp,t.id,key,fingerprint,stamp-15000,t.id,t.lease_hash,stamp):await run(db,`INSERT OR IGNORE INTO agent_tool_actions(task_id,action_key,tool,fingerprint,result,created_at) SELECT ?,?,?,?,'{"pending":true}',? WHERE ${leaseGuard}`,t.id,key,tool,fingerprint,stamp,t.id,t.lease_hash,stamp);
  if(!claimed.meta.changes)fail(409,'TOOL_ACTION_IN_PROGRESS','工具操作正在处理或租约失效，请重试相同标识');
  // The valid-lease reservation is the acceptance point. Accepted writes may finish after pause.
  const guard="EXISTS(SELECT 1 FROM agent_tool_actions WHERE task_id=? AND action_key=? AND fingerprint=? AND created_at=? AND json_extract(result,'$.pending')=1)",guardArgs=[t.id,key,fingerprint,stamp];
  try{
  let result,statements=[];
  if(tool==='files.create'){
   // The task owns at most one generated artifact. storeFile handles crash/retry deduplication.
   const existing=await one(db,'SELECT * FROM office_files WHERE source_task_id=? AND owner_id=?',t.id,t.requested_by);
   let saved;if(existing){const content=await readText(t,existing.id);if(content.content!==args.content||existing.name!==args.name)fail(409,'TOOL_ACTION_CONFLICT','本任务已经生成其他内容，请新建任务修改');saved=existing;}
   else saved=await office.storeFile(t.requested_by,t.workspace_id,{name:args.name,scope:await privateContext(t)?'private':'groups',groups:await privateContext(t)?[]:[t.conversation_id],source_task_id:t.id},new TextEncoder().encode(args.content),args.name,'text/markdown');
   // Verify a concurrent source_task_id winner has identical bytes before recording success.
   const actual=await readText(t,saved.id);if(actual.content!==args.content||saved.name!==args.name)fail(409,'TOOL_ACTION_CONFLICT','本任务已保存不同成果，请新建任务修改');
   result={file:{id:saved.id,name:saved.name,version:saved.current_version},conversation_id:t.conversation_id};
  }else if(tool==='knowledge.index'){
   const files=[];for(const fid of args.file_ids){const f=await readText(t,fid);if(f.truncated)fail(422,'KNOWLEDGE_SOURCE_TOO_LONG','知识源最多 60000 个字符，请拆分文件后纳入');files.push(f);}
   for(const f of files)statements.push(statement(db,`INSERT INTO knowledge_documents(id,workspace_id,conversation_id,file_id,version,content,source_task_id,indexed_by,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(conversation_id,file_id) DO UPDATE SET version=excluded.version,content=excluded.content,source_task_id=excluded.source_task_id,indexed_by=excluded.indexed_by,updated_at=excluded.updated_at WHERE excluded.version>=knowledge_documents.version`,['kd_'+(await hash(t.conversation_id+':'+f.id)).slice(0,32),t.workspace_id,t.conversation_id,f.id,f.version,f.content,t.id,t.requested_by,stamp,stamp,...guardArgs]));
   result={indexed:files.map(({id,name,version})=>({id,name,version})),conversation_id:t.conversation_id};
  }else{
   const wid='work_'+(await hash(t.id+':'+key)).slice(0,32),acceptance=args.acceptance.map(s=>({text:s,checked:false}));
   statements.push(statement(db,`INSERT OR IGNORE INTO work_items(id,workspace_id,conversation_id,owner_id,assignee_id,title,goal,status,acceptance,created_at,updated_at) SELECT ?,?,?,?,?,?,?,'open',?,?,? WHERE ${guard}`,[wid,t.workspace_id,t.conversation_id,t.requested_by,t.requested_by,args.title,args.goal,JSON.stringify(acceptance),stamp,stamp,...guardArgs]));
   statements.push(statement(db,`INSERT INTO work_item_events(work_item_id,user_id,message,created_at) SELECT ?,?,?,? WHERE ${guard} AND NOT EXISTS(SELECT 1 FROM work_item_events WHERE work_item_id=?)`,[wid,t.requested_by,'Agent 按请求创建工作单，等待负责人确认验收条件',stamp,...guardArgs,wid]));
   statements.push(statement(db,`INSERT OR IGNORE INTO work_item_tasks(work_item_id,task_id) SELECT ?,? WHERE ${guard}`,[wid,t.id,...guardArgs]));
   result={work_item:{id:wid,title:args.title,status:'open',assignee_id:t.requested_by},conversation_id:t.conversation_id};
  }
  statements.push(statement(db,`UPDATE agent_tool_actions SET result=? WHERE task_id=? AND action_key=? AND ${guard}`,[JSON.stringify(result),t.id,key,...guardArgs]));
  statements.push(changeStatement(db,{workspaceId:t.workspace_id,conversationId:t.conversation_id,type:tool==='knowledge.index'?'knowledge.updated':tool==='work_items.create'?'work_item.updated':'file.created',entityId:result.work_item?.id||result.file?.id||t.id,key:'tool-'+t.id+'-'+key}));
  await db.batch(statements);const receipt=await one(db,'SELECT * FROM agent_tool_actions WHERE task_id=? AND action_key=?',t.id,key);if(!receipt||parse(receipt.result)?.pending)fail(409,'TOOL_ACTION_IN_PROGRESS','操作尚未记录完成，请重试相同标识');if(receipt.fingerprint!==fingerprint)fail(409,'TOOL_ACTION_CONFLICT','操作标识已被其他内容使用');return parse(receipt.result);
  }catch(error){await run(db,"UPDATE agent_tool_actions SET created_at=0 WHERE task_id=? AND action_key=? AND fingerprint=? AND created_at=? AND json_extract(result,'$.pending')=1",t.id,key,fingerprint,stamp);throw error;}
 }
 // A task can publish one immutable binary result. Repeated uploads compare the actual
 // stored digest, including when a concurrent insert wins the source-task unique index.
 async function pdfArtifact(a,request,url){
  const identity={task_id:url.searchParams.get('task_id'),lease_token:request.headers.get('x-task-lease'),tool:'files.publish_pdf'};
  let task=await authorize(a,identity);
  const existing=()=>one(db,'SELECT f.id,f.name,f.current_version version,v.sha256,v.mime FROM office_files f JOIN office_file_versions v ON v.file_id=f.id AND v.version=f.current_version WHERE f.source_task_id=? AND f.owner_id=?',task.id,task.requested_by);
  async function receipt(){
   const file=await existing();if(!file)return null;
   await sharedFile(task,file.id);
   if(file.mime!=='application/pdf')fail(409,'TOOL_ACTION_CONFLICT','此任务已有其他成果');
   return file;
  }
  if(request.method==='GET')return json({file:await receipt()});
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请选择读取或提交 PDF');
  const name=text(url.searchParams.get('name'),'PDF 名称',160);
  if(!name.toLowerCase().endsWith('.pdf')||/[\\/\x00-\x1f]/.test(name)||request.headers.get('content-type')!=='application/pdf')fail(422,'INVALID_PDF','请提交 PDF 文件');
  const bytes=await readBytes(request,MAX_FILE_SIZE);
  if(!new TextDecoder().decode(bytes.slice(0,5)).startsWith('%PDF-')||!new TextDecoder().decode(bytes.slice(-1024)).includes('%%EOF'))fail(422,'INVALID_PDF','PDF 文件不完整');
  task=await authorize(a,identity);
  if(!await receipt()){
   const personal=await privateContext(task);
   await office.storeFile(task.requested_by,task.workspace_id,{name,scope:personal?'private':'groups',groups:personal?[]:[task.conversation_id],source_task_id:task.id},bytes,name,'application/pdf');
  }
  const file=await receipt(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  if(file.name!==name||file.sha256!==digest)fail(409,'TOOL_ACTION_CONFLICT','此任务已交付另一份文件');
  return json({file});
 }
 async function agentRoute(a,request,url){
  if(url.pathname==='/api/agent/artifacts/pdf')return pdfArtifact(a,request,url);
  if(url.pathname!=='/api/agent/tools')return null;if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请使用 POST');
  return json(await execute(a,await body(request)));
 }
 async function execute(a,d){
  if(!Object.hasOwn(schemas,d.tool))fail(400,'UNKNOWN_DATA_TOOL','数据工具不存在');validate(schemas[d.tool],d.args||{},'工具参数');const t=await authorize(a,d),args=d.args||{};
  let result;
  if(writeDataTools.includes(d.tool)){const key=text(d.action_key,'操作标识',64);result=await write(t,d.tool,args,key,await hash(stable({tool:d.tool,args})));}
  else if(d.tool==='conversation.read')result=await conversationRead(t,args);
  else if(d.tool==='files.search')result=await fileSearch(t,args);
  else if(d.tool==='files.read')result=await readText(t,args.file_id);
  else if(d.tool==='knowledge.search')result=await searchKnowledge(t,args);
  else result=await readWorks(t);
  return result;
 }
 return {agentRoute,execute};
}
