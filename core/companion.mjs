import {createSecretary} from './secretary.mjs';
import {body,changeStatement,fail,id,json,now,one,parse,rows,statement,text} from './util.mjs';

export const petKey='personal-companion';
const input={type:'object',properties:{text:{type:'string',minLength:1,maxLength:16000}},required:['text'],additionalProperties:false};
const capability={id:'personal.chat',name:'与小智对话',effect:'read',input_schema:input,output_schema:{type:'object',properties:{content:{type:'string'},message:{type:'string'},model:{type:'string'}},required:['content','message','model']}};
const manifest={schema_version:'1.0',agent_key:'personal.companion',name:'我的小智',description:'私聊、整理群内进展并交给本人审阅。',version:'1.0.0',metadata:{category:'personal',icon:'assistant'},capabilities:[capability]};
const ids=uid=>({workspace_id:'ps_'+uid,conversation_id:'pdm_'+uid,agent_id:'pet_'+uid});
const alias=/(?:^|[\s（(])@我的小智(?=$|[\s，。！？；：、,.!?;:()[\]{}）])/u;
export const callsCompanion=(group,value)=>group.kind==='group'&&alias.test(value);

export function createCompanion(db,services){
 const secretary=createSecretary(db,services);
 async function ensure(uid){
  const home=ids(uid);
  if(await one(db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',home.conversation_id,home.agent_id))return home;
  const stamp=now(),wid=home.workspace_id;
  await db.batch([
   statement(db,'INSERT OR IGNORE INTO workspaces(id,name,owner_id,created_at) VALUES(?,?,?,?)',[wid,'我的空间',uid,stamp]),
   statement(db,"INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role,created_at) VALUES(?,?,'owner',?)",[wid,uid,stamp])
  ]);
  try{await services.registerAgent(uid,wid,manifest,{fixedId:home.agent_id,scope:'private',runtime:'embedded',handlerKey:petKey});}
  catch(error){if(!await one(db,'SELECT 1 FROM agents WHERE id=? AND owner_id=?',home.agent_id,uid))throw error;}
  await services.createConversation(uid,wid,{kind:'direct',name:'我的小智',members:[home.agent_id]},{conversationId:home.conversation_id});
  return home;
 }
 async function prepareCommission(uid,origin,textValue){
  const home=await ensure(uid),prompt=textValue.replace(alias,' ').trim()||'请总结本群最近一周的进展，拟一份周报。';
  return services.sendMessage(uid,home.conversation_id,{client_id:'from-'+origin,text:prompt,calls:[{agent_id:home.agent_id,capability_id:capability.id,input:{text:prompt}}]},{prepareOnly:true,personalSource:origin});
 }
 const sourceJoin=' FROM personal_commissions pc JOIN messages m ON m.id=pc.source_message_id JOIN conversations c ON c.id=m.conversation_id ';
 async function source(taskId){return one(db,'SELECT m.id,m.seq,m.text,m.created_at,m.sender_id,m.conversation_id,c.name,c.workspace_id'+sourceJoin+'WHERE pc.task_id=?',taskId);}
 async function inbox(uid){
  const home=await ensure(uid);
  const cursor=await one(db,'SELECT COALESCE(MAX(seq),0) n FROM changes WHERE workspace_id=?',home.workspace_id);
  const [messages,jobs]=await Promise.all([
   rows(db,'SELECT id,text,sender_id,created_at,metadata FROM (SELECT * FROM messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 60) ORDER BY seq',home.conversation_id),
   rows(db,`SELECT t.id,t.status,t.updated_at,t.created_at,t.message_id,t.error,t.progress,t.waiting,t.revision,pc.published_message_id,
    c.id AS origin_id,c.name AS origin_name FROM tasks t LEFT JOIN personal_commissions pc ON pc.task_id=t.id
    LEFT JOIN messages m ON m.id=pc.source_message_id LEFT JOIN conversations c ON c.id=m.conversation_id
    WHERE t.agent_id=? AND t.conversation_id=? AND t.requested_by=? AND (t.status NOT IN ('completed','failed','canceled') OR t.id IN
    (SELECT id FROM tasks WHERE conversation_id=? ORDER BY created_at DESC LIMIT 25)) ORDER BY t.created_at DESC`,home.agent_id,home.conversation_id,uid,home.conversation_id)
  ]);
  return {...home,cursor:cursor.n,...await secretary.state(uid),messages:messages.map(m=>({...m,sources:parse(m.metadata,{}).sources||[],metadata:undefined})),jobs:jobs.map(j=>({...j,error:j.status==='failed'?'小智暂时无法完成这次请求，可以重试。':null,waiting:parse(j.waiting),progress:parse(j.progress)}))};
 }
 async function publish(uid,taskId,data){
  const home=ids(uid),task=await one(db,'SELECT t.*,pc.published_message_id FROM tasks t JOIN personal_commissions pc ON pc.task_id=t.id WHERE t.id=? AND t.agent_id=? AND t.requested_by=?',taskId,home.agent_id,uid);
  if(!task)fail(404,'NOT_FOUND','没有这份私人草稿');
  const origin=await source(taskId);await services.conversation(origin.conversation_id,uid);
  if(parse(task.waiting)?.action)fail(409,'REVIEW','请打开此操作的专属预览');
  if(task.published_message_id)return {message_id:task.published_message_id};
  if(data.confirm!==true||data.origin_id!==origin.conversation_id||data.revision!==task.revision||task.status!=='waiting_approval')fail(409,'REVIEW_CHANGED','请重新打开草稿，核对目标群和正文');
  const content=text(data.content,'发送正文',12000),draft=parse(task.waiting),mid=id('msg'),stamp=now(),key='published-'+taskId;
  const result=await db.batch([
   statement(db,`INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at)
    SELECT ?,?,?,?,'text',?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND revision=? AND status='waiting_approval')
    AND EXISTS(SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?)`,
    [mid,origin.conversation_id,home.agent_id,content,JSON.stringify({personal_author:uid,reply_to:{id:origin.id,sender_id:uid,text:origin.text.slice(0,500)}}),stamp,taskId,task.revision,origin.conversation_id,uid]),
   statement(db,'UPDATE personal_commissions SET published_message_id=? WHERE task_id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)',[mid,taskId,mid]),
   statement(db,"UPDATE tasks SET status='completed',output=?,waiting=NULL,revision=revision+1,last_event_key=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)",[JSON.stringify({content,message:'已发回「'+origin.name+'」',model:draft.model}),key,stamp,taskId,mid]),
   statement(db,"INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,'completed',?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)",[taskId,key,key,JSON.stringify({message:'本人已确认发送',decision:'approved',comment:text(data.comment??'','审批备注',1000,false)}),stamp,mid]),
   statement(db,"INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text','{}',? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)",[id('msg'),home.conversation_id,home.agent_id,'已发回「'+origin.name+'」。',stamp,mid]),
   ...[[origin.workspace_id,origin.conversation_id,'message.created',mid,key],[home.workspace_id,home.conversation_id,'task.completed',taskId,key+'-private']].map(([wid,cid,type,entity,changeId])=>
    statement(db,'INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)',[changeId,wid,cid,type,entity,stamp,mid]))
  ]);
  if(!result[0].meta.changes){
   await services.conversation(origin.conversation_id,uid);
   const published=await one(db,'SELECT published_message_id FROM personal_commissions WHERE task_id=?',taskId);
   if(published?.published_message_id)return {message_id:published.published_message_id};
   fail(409,'REVIEW_CHANGED','草稿状态已变化，请重新打开');
  }
  return {message_id:mid};
 }
 async function route(request,url,user){
  if(url.pathname==='/api/personal'&&request.method==='GET')return json(await inbox(user.id));
  const extra=await secretary.route(request,url,user.id);if(extra)return extra;
  if(url.pathname==='/api/personal/roster'&&request.method==='GET')return json({candidates:await secretary.candidates(user.id,text(url.searchParams.get('workspace_id'),'频道',100))});
  const retry=url.pathname.match(/^\/api\/personal\/jobs\/([^/]+)\/retry$/);
  if(retry&&request.method==='POST'){
   const home=ids(user.id),key=id('retry'),stamp=now(),taskId=retry[1];
   const [updated]=await db.batch([
    statement(db,"UPDATE tasks SET status='queued',error=NULL,progress=NULL,revision=revision+1,updated_at=?,last_event_key=? WHERE id=? AND requested_by=? AND agent_id=? AND status='failed'",[stamp,key,taskId,user.id,home.agent_id]),
    statement(db,"INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,'queued',?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)",[taskId,key,key,JSON.stringify({message:'本人已重试'}),stamp,taskId,key]),
    changeStatement(db,{workspaceId:home.workspace_id,conversationId:home.conversation_id,type:'task.updated',entityId:taskId})
   ]);
   if(!updated.meta.changes)fail(409,'TASK_CHANGED','任务已变化，请重新查看');
   return json({ok:true});
  }
  const match=url.pathname.match(/^\/api\/personal\/reviews\/([^/]+)\/publish$/);
  if(match&&request.method==='POST')return json(await publish(user.id,match[1],await body(request)));
  return null;
 }
 return {ensure,inbox,prepareCommission,source,route,secretary};
}
