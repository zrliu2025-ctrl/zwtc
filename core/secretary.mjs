import {memberGrantSql} from './agent-sharing.mjs';
import {body,fail,id,json,now,one,parse,rows,statement,text} from './util.mjs';
import {assetScopeSql} from './access-scope.mjs';
import {dashboardSnapshot} from './dashboard.mjs';

const modes=new Set(['auto','web','search','group','discussion','minutes','follow','brief','preference','check']);
const short=(v,n)=>String(v??'').trim().slice(0,n);
const privateChat=uid=>'pdm_'+uid;
export function createSecretary(db,services){
 async function message(uid,mid){
  const m=await one(db,'SELECT m.id,m.text,m.seq,m.sender_id,m.created_at,m.conversation_id,c.kind,c.workspace_id,c.name,p.name author FROM messages m JOIN conversations c ON c.id=m.conversation_id LEFT JOIN principals p ON p.id=m.sender_id WHERE m.id=?',mid);
  if(!m)fail(404,'MESSAGE_NOT_FOUND','找不到引用的消息');
  await services.conversation(m.conversation_id,uid);return m;
 }
 async function context(uid,d){
  const wid=text(d.workspace_id,'参考频道',100);await services.member(wid,uid);
  const result={workspace_id:wid,mode:modes.has(d.mode)?d.mode:'auto'};
  if(d.conversation_id){const c=await services.conversation(d.conversation_id,uid);if(c.workspace_id!==wid)fail(403,'SCOPE','会话不在当前频道');result.conversation_id=c.id;}
  if(d.message_id){const m=await message(uid,d.message_id);if(m.workspace_id!==wid||result.conversation_id&&result.conversation_id!==m.conversation_id)fail(403,'SCOPE','消息来源与会话不一致');Object.assign(result,{conversation_id:m.conversation_id,message_id:m.id});}
  if(d.basis_id){const m=await message(uid,d.basis_id);if(m.conversation_id!==privateChat(uid)||m.sender_id!=='pet_'+uid)fail(403,'SCOPE','请选择小智的私人检索结果');result.basis_id=m.id;}
  if(d.file_id){const f=await services.office.asset('file',d.file_id,uid);if(f.workspace_id!==wid)fail(403,'SCOPE','文件不在当前频道');result.file_id=f.id;}
  if(result.mode==='check'&&!d.follow_id)fail(400,'FOLLOWUP','缺少跟进事项');
  if(d.follow_id){const item=await one(db,'SELECT * FROM secretary_followups WHERE id=? AND owner_id=? AND workspace_id=?',d.follow_id,uid,wid);if(!item)fail(404,'FOLLOWUP','找不到此跟进');result.follow_id=item.id;}
  return result;
 }
 async function defaults(uid){
  const w=await one(db,"SELECT workspace_id FROM workspace_members WHERE user_id=? ORDER BY (workspace_id LIKE 'ps_%'),created_at LIMIT 1",uid);
  return {workspace_id:w.workspace_id,mode:'auto'};
 }
 async function state(uid){
  const settings=await one(db,'SELECT preference,brief_time,brief_workspace FROM secretary_settings WHERE user_id=?',uid);
  const followups=await rows(db,"SELECT id,title,assignee,due_at,status,workspace_id FROM secretary_followups WHERE owner_id=? AND status!='done' ORDER BY due_at LIMIT 80",uid);
  return {settings:settings||{preference:'',brief_time:null,brief_workspace:null},followups};
 }
 async function candidates(uid,wid){
  await services.member(wid,uid);
  return rows(db,`SELECT p.id,p.name,'成员' kind,COALESCE(NULLIF(u.department,''),NULLIF(u.job_title,''),'') detail FROM workspace_members wm JOIN principals p ON p.id=wm.user_id LEFT JOIN user_profiles u ON u.user_id=p.id WHERE wm.workspace_id=? AND p.id!=?
   UNION ALL SELECT a.id,a.name,'Agent',a.description FROM agents a WHERE a.workspace_id=? AND a.enabled=1 AND (a.scope='team' OR a.owner_id=? OR ${memberGrantSql('a')}) AND COALESCE(a.handler_key,'')!='personal-companion' ORDER BY name`,wid,uid,wid,uid,uid);
 }
 async function fileFacts(uid,fid,readPdf){
  const f=await services.office.asset('file',fid,uid),v=await one(db,'SELECT mime,size,storage_key FROM office_file_versions WHERE file_id=? AND version=?',fid,f.current_version);
  let excerpt='';
  if(v&&/^(text\/|application\/json)/.test(v.mime)&&services.fileStore){const bytes=await services.fileStore.get(v.storage_key);if(bytes)excerpt=new TextDecoder().decode(bytes.slice(0,12000)).slice(0,4000);}
  if(!excerpt&&v?.mime==='application/pdf'&&readPdf&&services.fileStore){const bytes=await services.fileStore.get(v.storage_key);if(bytes)excerpt=await readPdf(bytes);}
  return {id:f.id,name:f.name,version:f.current_version,excerpt:excerpt||'仅取得文件名和版本，可读文字为空'};
 }
 async function search(uid,wid,terms){
  const seen=new Map();
  for(const term of [...new Set(terms.map(q=>short(q,100)).filter(Boolean))].slice(0,4)){
   const found=await services.office.search(uid,wid,term);
   const indexed=await rows(db,`SELECT f.id,f.name,substr(k.content,MAX(1,instr(lower(k.content),lower(?))-90),360) excerpt
    FROM knowledge_documents k JOIN office_files f ON f.id=k.file_id AND k.version=f.current_version JOIN conversation_members cm ON cm.conversation_id=k.conversation_id AND cm.principal_id=?
    WHERE f.workspace_id=? AND ${assetScopeSql('f','file')} AND instr(lower(k.content),lower(?))>0 LIMIT 6`,term,uid,wid,uid,uid,term);
   found.files=[...indexed,...found.files];
   for(const [key,type] of [['messages','message'],['tasks','task'],['files','file'],['work_items','work']]){
    for(const item of found[key].slice(0,6)){
     const ref={kind:type,id:item.id,workspace_id:wid,conversation_id:item.conversation_id||null,label:short(item.name||item.title||item.text,100),excerpt:short(item.excerpt||item.text||item.status||item.name||item.title,360)};
     if(!seen.has(ref.id))seen.set(ref.id,ref);
    }
   }
  }
  return [...seen.values()].slice(0,18);
 }
 async function basis(uid,ctx){
  const entry=await one(db,'SELECT metadata FROM messages WHERE id=? AND conversation_id=? AND sender_id=?',ctx.basis_id,privateChat(uid),'pet_'+uid),facts=[];
  for(const r of (parse(entry?.metadata,{})?.sources||[]).filter(r=>r.workspace_id===ctx.workspace_id).slice(0,12)){
   try{
    if(r.kind==='message'){const m=await message(uid,r.id);facts.push({author:m.author,group:m.name,text:short(m.text,480)});}
    else if(r.kind==='file'){const f=await services.office.asset('file',r.id,uid);facts.push({file:f.name});}
    else if(['task','work'].includes(r.kind)){await services.conversation(r.conversation_id,uid);facts.push({kind:r.kind,title:r.label});}
   }catch(e){if(![403,404].includes(e.status))throw e;}
  }
  return facts;
 }
 async function brief(uid,wid){
  await services.member(wid,uid);
  const d=await dashboardSnapshot({db,userId:uid,workspaceId:wid}),{followups}=await state(uid);
  return {pending:d.tasks.filter(t=>t.needs_attention).slice(0,6).map(t=>({title:t.title,status:t.status})),work:d.work_items.slice(0,6).map(w=>({title:w.title,due_at:w.due_at,status:w.status})),alerts:d.alerts.slice(0,4).map(a=>a.title),followups:followups.filter(f=>f.workspace_id===wid).slice(0,6),summary:d.summary};
 }
 async function replyTo(uid,mid){const m=await message(uid,mid);return {id:m.id,sender_id:m.sender_id,text:short(m.text,500)};}
 async function confirm(uid,tid,d){
  const t=await one(db,'SELECT * FROM tasks WHERE id=? AND requested_by=? AND agent_id=? AND conversation_id=?',tid,uid,'pet_'+uid,privateChat(uid));
  if(!t)fail(404,'REVIEW','没有这项私人委托');
  if(d.confirm!==true)fail(409,'CONFIRM','请先确认这项操作');
  if(t.status==='completed'&&parse(t.output)?.secretary)return parse(t.output);
  const w=parse(t.waiting);
  if(t.status!=='waiting_approval'||t.revision!==d.revision||!w?.action||w.action!==d.action)fail(409,'REVIEW_CHANGED','任务已变化，请重新打开');
  const ctx=await context(uid,w.context),wid=ctx.workspace_id,stamp=now(),event=id('approval'),args=[tid,event];
  const guard=' WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)',effects=[];
  const insert=(sql,values)=>effects.push(statement(db,sql+guard,[...values,...args]));
  let content='',sources=[];
  if(w.action==='group'){
   const available=await candidates(uid,wid),allowed=new Set(available.map(c=>c.id)),members=d.members;
   if(!Array.isArray(members)||members.length>60||members.some(m=>!allowed.has(m)))fail(409,'MEMBERS','成员已变化，请检查名单');
   const name=text(d.name,'群名',60),intro=text(d.content||'','开场消息',6000,false),cid=id('conv');
   effects.push(...await services.createConversation(uid,wid,{kind:'group',name,members},{conversationId:cid,approval:{id:tid,key:event}}));
   if(intro)insert("INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text',?,?",[id('msg'),cid,'pet_'+uid,intro,JSON.stringify({personal_author:uid}),stamp]);
   content='已创建「'+name+'」。';sources=[{kind:'chat',workspace_id:wid,id:cid,label:name}];
  }else if(w.action==='follow'){
   const title=text(d.name,'跟进事项',180),assignee=text(d.assignee||'我','负责人',80),due=Number(d.due_at);
   if(!Number.isSafeInteger(due)||due<=stamp)fail(400,'DUE','请选择将来的提醒时间');
   insert("INSERT INTO secretary_followups(id,owner_id,workspace_id,source_message,title,assignee,due_at) SELECT ?,?,?,?,?,?,?",[tid,uid,wid,ctx.message_id||null,title,assignee,due]);content='已记录跟进「'+title+'」，到期会私下提醒。';
  }else if(w.action==='preference'){
   const value=text(d.content||'','工作偏好',1000,false);
   effects.push(statement(db,'INSERT INTO secretary_settings(user_id,preference) SELECT ?,?'+guard+' ON CONFLICT(user_id) DO UPDATE SET preference=excluded.preference',[uid,value,...args]));content='工作偏好已保存。';
  }else if(w.action==='post'){
   const c=await services.conversation(ctx.conversation_id,uid);if(c.kind!=='group')fail(409,'GROUP','请选择原群');const mid=id('msg'),value=text(d.content,'发送正文',12000);
   insert("INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text',?,?",[mid,c.id,'pet_'+uid,value,JSON.stringify({personal_author:uid,...(ctx.message_id?{reply_to:await replyTo(uid,ctx.message_id)}:{})}),stamp]);
   insert("INSERT INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'message.created',?,?",[id('chg'),wid,c.id,mid,stamp]);
   content='已发回「'+c.name+'」。';sources=[{kind:'message',workspace_id:wid,id:mid,conversation_id:c.id,label:c.name}];
  }else fail(400,'ACTION','未知的秘书操作');
  const output={secretary:true,content,message:content,model:w.model,sources};
  insert("INSERT INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,'completed',?,?",[tid,event,event,JSON.stringify({message:content,decision:'approved',comment:text(d.comment??'','审批备注',1000,false)}),stamp]);
  insert("INSERT INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'text',?,?",[id('msg'),privateChat(uid),'pet_'+uid,content,JSON.stringify({sources}),stamp]);
  insert("INSERT INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'task.completed',?,?",[id('chg'),'ps_'+uid,privateChat(uid),tid,stamp]);
  const [result]=await db.batch([statement(db,"UPDATE tasks SET status='completed',output=?,revision=revision+1,waiting=NULL,last_event_key=?,updated_at=? WHERE id=? AND status='waiting_approval' AND revision=?",[JSON.stringify(output),event,stamp,tid,t.revision]),...effects]);
  if(!result.meta.changes){const old=parse((await one(db,'SELECT output FROM tasks WHERE id=?',tid)).output);if(old?.secretary)return old;fail(409,'REVIEW_CHANGED','任务已变化');}
  return output;
 }
 async function route(request,url,uid){
  if(request.method!=='POST')return null;
  const path=url.pathname;
  if(path==='/api/personal/settings'){
   const d=await body(request),pref=text(d.preference||'','工作偏好',1000,false),time=d.brief_time||null;
   if(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail(400,'TIME','请选择有效的简报时间');
   if(time)await services.member(d.workspace_id,uid);
   await db.batch([statement(db,'INSERT INTO secretary_settings(user_id,preference,brief_time,brief_workspace) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET preference=excluded.preference,brief_time=excluded.brief_time,brief_workspace=excluded.brief_workspace',[uid,pref,time,time?d.workspace_id:null]),privateChange(uid)]);return json({ok:true});
  }
  const approve=path.match(/^\/api\/personal\/actions\/([^/]+)\/confirm$/);if(approve)return json(await confirm(uid,approve[1],await body(request)));
  const done=path.match(/^\/api\/personal\/followups\/([^/]+)\/done$/);
  if(done){const [r]=await db.batch([statement(db,"UPDATE secretary_followups SET status='done' WHERE owner_id=? AND id=?",[uid,done[1]]),privateChange(uid)]);if(!r.meta.changes)fail(404,'FOLLOWUP','找不到这项跟进');return json({ok:true});}
  return null;
 }
 function privateChange(uid){return statement(db,"INSERT INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) VALUES(?,?,?,'personal.updated',?,?)",[id('chg'),'ps_'+uid,privateChat(uid),uid,now()]);}
 async function tick(){
  const current=now(),local=new Date(current+8*3600000).toISOString(),day=local.slice(0,10),clock=local.slice(11,16);
  const due=await rows(db,`SELECT f.*,(SELECT payload FROM task_events WHERE task_id=f.id AND type='waiting_approval' ORDER BY seq DESC LIMIT 1) proposal
   FROM secretary_followups f WHERE status='open' AND due_at<=? ORDER BY due_at LIMIT 25`,current);
  for(const f of due){
   let ctx={workspace_id:f.workspace_id,mode:'check',follow_id:f.id};
   const original=parse(f.proposal,{})?.context;
   if(original){try{ctx=await context(f.owner_id,{...original,mode:'check',follow_id:f.id});}catch(e){if(![403,404].includes(e.status))throw e;}}
   try{await services.sendMessage(f.owner_id,privateChat(f.owner_id),{client_id:'due-'+f.id,text:'跟进到期：'+f.title,personal_context:ctx});}catch(e){if(e.status!==404&&e.status!==403)throw e;}
   await statement(db,"UPDATE secretary_followups SET status='notified' WHERE id=? AND status='open'",[f.id]).run();
  }
  const daily=await rows(db,"SELECT * FROM secretary_settings WHERE brief_time<=? AND brief_time IS NOT NULL AND COALESCE(last_brief,'')!=? LIMIT 25",clock,day);
  for(const s of daily){
   try{await services.sendMessage(s.user_id,privateChat(s.user_id),{text:'我的每日简报',client_id:'daily-'+day,personal_context:{workspace_id:s.brief_workspace,mode:'brief'}});}catch(e){if(![403,404,409].includes(e.status))throw e;}
   await statement(db,'UPDATE secretary_settings SET last_brief=? WHERE user_id=?',[day,s.user_id]).run();
  }
 }
 return {context,defaults,message,fileFacts,state,candidates,search,basis,brief,route,tick};
}
