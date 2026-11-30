import {ApiError,body,changeStatement,fail,id,json,now,one,rows,run,statement,text} from '../../core/util.mjs';
import {assetScopeSql} from '../../core/access-scope.mjs';
import {normalizeManifest,validate} from '../../core/contracts.mjs';
import {redactSecrets} from '../steward/responses.mjs';
import {applyPatch,blank,manifest,obj,readiness,str,sharedTemplate,tools} from './blueprint.mjs';
import {assertReady,casesFor,runHarness,tailor} from './harness.mjs';

import {capabilityCards,configureCard,cardTurns,matchCardRequest} from './capability-cards.mjs';

import {adjustDraft,designerState,withoutBrokenWorkflow} from './designer.mjs';

const base='/api/agent-studio/';
function changed(){fail(409,'STUDIO_CHANGED','草稿已有新版本，请重新打开后继续。');}
function view(row,mock){
 const draft=JSON.parse(row.draft);
 return {draft,designer:designerState(draft),...(row.sharing?{sharing:JSON.parse(row.sharing)}:{}),cards:capabilityCards,tool_labels:tools,editing_agent_id:row.editing_agent_id,revision:row.revision,tested_revision:row.tested_revision,messages:JSON.parse(row.messages),mock_mode:mock,...readiness(draft)};
}
function eventStream(work){
 const enc=new TextEncoder();
 return new Response(new ReadableStream({async start(ctrl){
  const emit=(type,data)=>ctrl.enqueue(enc.encode('event: '+type+'\ndata: '+JSON.stringify(data)+'\n\n'));
  try{emit('progress',{message:'小智正在整理工作规则'});emit('result',await work());}
  catch(e){emit('error',{message:e instanceof ApiError?e.message:'这次定制没有完成，请重试。'});}
  finally{ctrl.close();}
 }}),{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
}
export function agentStudio(model,models){
 async function get(s,uid,sid){
  const r=await one(s.db,'SELECT * FROM agent_studio_sessions WHERE id=? AND owner_id=?',sid,uid);
  if(!r)fail(404,'STUDIO_MISSING','找不到这份 Agent 草稿');
  await s.member(r.workspace_id,uid);return r;
 }
 async function route(s,user,req,url){
  const path=url.pathname.slice(base.length),uid=user.id,db=s.db;
  if((path==='templates'||path==='sessions')&&req.method==='GET'){
   const wid=(await s.workspaceFor(uid,url.searchParams.get('workspace_id'))).id;
   if(path==='templates'){
    const data=await rows(db,'SELECT id,template FROM agent_studio_sessions WHERE workspace_id=? AND template IS NOT NULL ORDER BY updated_at DESC LIMIT 80',wid);
    return json({templates:data.map(r=>({id:r.id,...JSON.parse(r.template)}))});
   }
   return json({sessions:await rows(db,"SELECT id,json_extract(draft,'$.name') name,updated_at FROM agent_studio_sessions WHERE owner_id=? AND workspace_id=? AND agent_id IS NULL AND json_extract(draft,'$.status')='draft' ORDER BY updated_at DESC LIMIT 30",uid,wid)});
  }
  if(path==='sessions'&&req.method==='POST'){
   const d=await body(req),w=await s.workspaceFor(uid,d.workspace_id),sid=id('agt');let draft=blank(sid);
   if(d.from_template_id){const src=await one(db,'SELECT template FROM agent_studio_sessions WHERE id=? AND workspace_id=? AND template IS NOT NULL',text(d.from_template_id,'模板',100),w.id);
    if(!src)fail(404,'STUDIO_TEMPLATE','模板不存在或不在当前频道');
    const shared=JSON.parse(src.template);
    const prefix=shared.name.slice(0,24);
    let name=prefix,index=1;
    while(await one(db,'SELECT 1 FROM agents WHERE workspace_id=? AND name=?',w.id,name)){name=prefix+' · 副本'+(index===1?'':index);index++;}
    draft=applyPatch(draft,{...shared,name});
   }
   await run(db,'INSERT INTO agent_studio_sessions(id,owner_id,workspace_id,draft,updated_at) VALUES(?,?,?,?,?)',sid,uid,w.id,JSON.stringify(draft),now());
   return json(view(await get(s,uid,sid),model.mock),201);
  }
  const match=path.match(/^sessions\/([^/]+)(?:\/(chat|draft|card|adjust|preview|fitting-room\/cases|fitting-room\/run|publish|edit|connection))?$/);
  if(!match)fail(404,'STUDIO_ROUTE','定制接口不存在');
  const [,sid,action]=match,row=await get(s,uid,sid),draft=JSON.parse(row.draft);
  async function sessionView(session,agent=null){
   const result=view(session,model.mock);
   if(!result.sharing&&session.editing_agent_id){
    agent??=await one(db,'SELECT id,scope FROM agents WHERE id=?',session.editing_agent_id);
    result.sharing=await s.getSharing(agent);
   }
   return result;
  }
  if(!action&&req.method==='GET')return json(await sessionView(row));
  if(action==='connection'&&row.agent_id)return connection(s,uid,row,req);
  if(req.method!=='POST')fail(405,'METHOD','请使用 POST');
  const d=await body(req);
  if(action==='edit'&&row.agent_id){
   const agent=await one(db,'SELECT id,version,scope FROM agents WHERE id=?',row.agent_id);
   const editId=sid+'_edit_'+agent.version.replaceAll('.','_');
   const copy={...draft,id:editId,status:'draft'};
   if(copy.device_profile)copy.device_profile={...copy.device_profile,mode:'virtual'};
   await run(db,"INSERT OR IGNORE INTO agent_studio_sessions(id,owner_id,workspace_id,draft,messages,editing_agent_id,base_version,updated_at) VALUES(?,?,?,?,?,?,?,?)",editId,uid,row.workspace_id,JSON.stringify(copy),row.messages,sid,agent.version,now());
   return json({...await sessionView(await get(s,uid,editId),agent),scope:agent.scope,shared:!!row.template});
  }
  if(row.agent_id||draft.status==='published'){
   if(action==='publish'){const aid=row.agent_id||row.editing_agent_id;return json({agent_id:aid,shared:!!(await get(s,uid,aid)).template,scope:(await one(db,'SELECT scope FROM agents WHERE id=?',aid)).scope});}
   fail(409,'STUDIO_PUBLISHED','此版本已发布，请从 Agent 详情打开最新版本。');
  }
  if(d.revision!==undefined&&d.revision!==row.revision)changed();
  const messages=JSON.parse(row.messages);
  async function persist(next,transcript,sharing=row.sharing){
   next=withoutBrokenWorkflow(next);
   const saved=await run(db,'UPDATE agent_studio_sessions SET draft=?,messages=?,sharing=?,revision=revision+1,tested_revision=NULL,updated_at=? WHERE id=? AND revision=? AND agent_id IS NULL',JSON.stringify(next),JSON.stringify(transcript),sharing,now(),sid,row.revision);
   if(!saved.meta.changes)changed();
   return view(await get(s,uid,sid),model.mock);
  }
  async function changeCard(id,enabled,request){
   const next=configureCard(draft,id,enabled);
   const turns=cardTurns(id,enabled,request);
   if(next===draft){
    if(!request)return view(row,model.mock);
    turns[1].content=enabled?'这项能力已经添加了。':'当前没有添加这项能力。';
   }
   const history=[...messages,...turns].slice(-40);
   return {...await persist(next,history),assistant_message:turns[1].content};
  }
  if(action==='chat'){
   const message=redactSecrets(text(d.message,'定制消息',10000));
   const inputs=d.references??[];
   if(!Array.isArray(inputs))fail(400,'STUDIO_REFERENCE','参考资料格式不正确');
   const references=inputs.map(r=>({name:redactSecrets(text(r?.name,'资料名称',255)),excerpt:redactSecrets(text(r?.excerpt,'资料摘录',8500))}));
   const request=[message,...references.map(r=>'参考资料（'+r.name+'，文字摘录）\n'+r.excerpt)].join('\n');
   if(request.length>10000)fail(400,'STUDIO_REFERENCE','文字和参考资料较长，请分条发送。');
   const work=async()=>{
    const card=!references.length&&matchCardRequest(message);
    if(card)return changeCard(card.id,card.enabled,message);
    const reply=await tailor(model,draft,messages,request,req.signal);
    const patch=reply.patch,assistant_message=reply.assistant_message.replace(/JSON\s*Schema|JSON/gi,'工作配置').replace(/Tool\s*Calling/gi,'调用能力').replace(/Prompt/gi,'工作指令');
    const history=[...messages,{role:'user',content:message,...(references.length?{references}:{})},{role:'assistant',content:assistant_message}].slice(-40);
    return {...await persist(applyPatch(draft,patch),history),assistant_message};
   };
   return req.headers.get('accept')?.includes('text/event-stream')?eventStream(work):json(await work());
  }
  if(action==='draft'){
   const sharing=d.sharing===undefined?row.sharing:JSON.stringify(await s.validateSharing(uid,row.workspace_id,d.sharing));
   return json(await persist(applyPatch(draft,d.patch??{}),messages,sharing));
  }
  if(action==='adjust'){
   const change=adjustDraft(draft,d);
   const independentChoice=d.kind==='link'&&d.value==='independent'&&messages.at(-1)?.workflow_choice!=='independent';
   if(!independentChoice&&JSON.stringify(change.draft)===JSON.stringify(draft))return json(view(row,model.mock));
   const label=d.kind==='bundle'?'添加推荐组合':d.kind==='link'?(d.value==='linked'?'把三项能力串起来':'分别使用这三项能力'):String(d.value);
   const transcript=[...messages,{role:'user',content:label},{role:'assistant',content:change.reply,...(d.kind==='option'&&d.id!=='style'?{card_id:d.id}:{}),...(d.kind==='link'?{workflow_choice:d.value}:{})}].slice(-40);
   return json(await persist(change.draft,transcript));
  }
  if(action==='preview'){
   if(!draft.skills.length)fail(409,'STUDIO_NO_SKILLS','先告诉小智要做什么，或添加一项能力。');
   const input=redactSecrets(text(d.test_input,'试用内容',4000));
   const event=d.scenario==='device_fault'?{type:'device_event',description:input,properties:{error_code:'E04'}}:null;
   return json({...await runHarness(model,draft,{input,event,signal:req.signal,preview:true}),revision:row.revision});
  }
  if(action==='card')return json(await changeCard(d.card_id,d.enabled));
  if(action==='publish'){
   assertReady(draft);
   if(row.tested_revision!==row.revision)fail(409,'STUDIO_UNTESTED','请先测试当前版本，再发布');
   const shared=d.share_as_template===true;
   if(row.editing_agent_id)return publishEdit(s,row,draft,d,shared);
   const sharing=d.scope!==undefined?d:row.sharing?JSON.parse(row.sharing):{scope:'private'};
   const published={...draft,status:'published',is_shared_template:shared};
   // Register, install, freeze the tested revision and expose its public projection atomically.
   try{await s.registerAgent(uid,row.workspace_id,manifest(draft),{runtime:'studio',scope:sharing.scope,member_ids:sharing.member_ids,groups:sharing.groups,fixedId:sid,configStatement:aid=>statement(db,
    'UPDATE agent_studio_sessions SET agent_id=?,template=?,draft=CASE WHEN revision=? AND tested_revision=revision AND agent_id IS NULL THEN ? ELSE NULL END,updated_at=? WHERE id=?',
    [aid,shared?JSON.stringify(sharedTemplate(draft)):null,row.revision,JSON.stringify(published),now(),sid])});}
   catch(e){if(e.message?.includes('NOT NULL constraint failed: agent_studio_sessions.draft'))changed();const current=await get(s,uid,sid);if(!current.agent_id)throw e;}
   return json({agent_id:sid,shared:!!(await get(s,uid,sid)).template,scope:(await one(db,'SELECT scope FROM agents WHERE id=?',sid)).scope});
  }
  assertReady(draft);
  if(action==='fitting-room/cases')return json({revision:row.revision,cases:await casesFor(model,draft,req.signal)});
  if(action==='fitting-room/run'){
   const event=d.simulated_event??null;
   if(event)validate(obj({type:{enum:['device_event','schedule']},description:str(2000),properties:{type:'object',maxProperties:16,additionalProperties:{anyOf:[str(100,0),{type:'number'},{type:'boolean'}]}}},['type','description']),event,'模拟事件');
   const input=redactSecrets(text(event?event.description:d.test_input,'测试输入',4000));
   const result=await runHarness(model,draft,{input,event,signal:req.signal});
   const saved=await run(db,'UPDATE agent_studio_sessions SET tested_revision=revision WHERE id=? AND revision=? AND agent_id IS NULL',sid,row.revision);
   if(!saved.meta.changes)changed();return json({...result,revision:row.revision,mock_mode:model.mock});
  }
  fail(404,'STUDIO_ROUTE','定制接口不存在');
 }
 async function publishEdit(s,row,draft,data,shared){
  const db=s.db,aid=row.editing_agent_id,agent=await one(db,'SELECT * FROM agents WHERE id=? AND owner_id=?',aid,row.owner_id);
  if(!agent||agent.version!==row.base_version)changed();
  const current=await get(s,row.owner_id,aid),parts=agent.version.split('.');
  parts[2]=String(Number(parts[2])+1);const version=parts.join('.');
  const requested=data.scope!==undefined?data:row.sharing?JSON.parse(row.sharing):null;
  const sharing=requested?await s.validateSharing(row.owner_id,row.workspace_id,requested):null;
  const previous=JSON.parse(current.draft),published={...draft,id:aid,status:'published',is_shared_template:shared};
  const deviceId=published.category==='device'?current.device_id:null;
  if(deviceId&&published.device_profile)published.device_profile={...published.device_profile,mode:'real'};
  const spec=normalizeManifest({...manifest(published),version}),stamp=now();
  const clash=await one(db,'SELECT id FROM agents WHERE workspace_id=? AND name=? AND id<>?',row.workspace_id,published.name,aid);
  if(clash)fail(409,'AGENT_ALREADY_EXISTS','频道中已有同名 Agent，请换一个名称');
  // Compare-and-swap both the tested revision and the live version inside one transaction.
  try{await db.batch([
   statement(db,"UPDATE agent_studio_sessions SET draft=CASE WHEN revision=? AND tested_revision=revision AND json_extract(draft,'$.status')='draft' AND EXISTS(SELECT 1 FROM agents WHERE id=? AND version=?) THEN ? ELSE NULL END,revision=revision+1,updated_at=? WHERE id=?",[row.revision,aid,row.base_version,JSON.stringify({...published,id:row.id}),stamp,row.id]),
   statement(db,'INSERT OR IGNORE INTO studio_versions(agent_id,version,blueprint) VALUES(?,?,?)',[aid,agent.version,JSON.stringify(previous)]),
   statement(db,'INSERT INTO agent_versions(agent_id,version,manifest,created_at) VALUES(?,?,?,?)',[aid,version,JSON.stringify(spec),stamp]),
   statement(db,'UPDATE agents SET version=?,name=?,description=?,metadata=?,scope=COALESCE(?,scope) WHERE id=?',[version,published.name,published.summary,JSON.stringify(spec.metadata),sharing?.scope??null,aid]),
   statement(db,'UPDATE principals SET name=? WHERE id=?',[published.name,aid]),
   statement(db,'UPDATE agent_studio_sessions SET draft=?,messages=?,revision=revision+1,tested_revision=revision+1,template=?,device_id=?,updated_at=? WHERE agent_id=?',[JSON.stringify(published),row.messages,shared?JSON.stringify(sharedTemplate(published)):null,deviceId,stamp,aid]),
   ...(sharing?s.grantStatements(aid,sharing,true):[]),
   changeStatement(db,{workspaceId:row.workspace_id,type:'agent.updated',entityId:aid})
  ]);}catch(e){if(/constraint/i.test(e.message))changed();throw e;}
  return json({agent_id:aid,shared,scope:(await one(db,'SELECT scope FROM agents WHERE id=?',aid)).scope,version});
 }
 async function deviceChoices(s,uid,wid){
  return rows(s.db,`SELECT DISTINCT a.id,a.name FROM office_resources r JOIN agents a ON a.id=r.agent_id AND a.workspace_id=r.workspace_id WHERE r.workspace_id=? AND a.enabled=1 AND ${assetScopeSql('r','resource')} ORDER BY a.name`,wid,uid,uid);
 }
 async function connection(s,uid,row,req){
  const isDevice=JSON.parse(row.draft).category==='device';
  if(req.method==='GET')return json({device_id:row.device_id,devices:isDevice?await deviceChoices(s,uid,row.workspace_id):[],supports_custom_model:!!models,custom_model:!!await one(s.db,'SELECT 1 FROM agent_model_configs WHERE agent_id=?',row.id)});
  if(req.method!=='POST')fail(405,'METHOD','请使用 POST');
  const d=await body(req);
  if(d.kind==='device'&&isDevice){
   if(d.device_id&&!(await deviceChoices(s,uid,row.workspace_id)).some(x=>x.id===d.device_id))fail(403,'STUDIO_DEVICE','请选择当前频道已授权的设备资源');
   const draft=JSON.parse(row.draft);
   draft.device_profile={...(draft.device_profile||{model:'',location:'',warranty_until:'',mock_properties:{}}),mode:d.device_id?'real':'virtual'};
   await run(s.db,'UPDATE agent_studio_sessions SET device_id=?,draft=? WHERE id=?',d.device_id||null,JSON.stringify(draft),row.id);
  }else if(d.kind==='default_model')await run(s.db,'DELETE FROM agent_model_configs WHERE agent_id=?',row.id);
  else if(d.kind==='model'){if(!models)fail(503,'STUDIO_MODEL_HOST','自定义连接器需要 Node 团队服务');await models.bindStudio(s,uid,row.id,d.config);}
  else fail(400,'STUDIO_CONNECTION','连接器类型无效');
  return json({ok:true});
 }
 async function execute(s,a,job,signal){
  const row=await one(s.db,'SELECT * FROM agent_studio_sessions WHERE agent_id=?',a.id);
  const historical=await one(s.db,'SELECT blueprint FROM studio_versions WHERE agent_id=? AND version=?',a.id,job.agent_version);
  const draft=JSON.parse(historical?.blueprint||row.draft),config=await one(s.db,'SELECT 1 FROM agent_model_configs WHERE agent_id=?',a.id);
  const decision=job.signals.at(-1)?.payload;
  const live=async action=>{
   if(action.tool==='work_item.create'){
    const content=job.input.text;
    return s.executeDataTool(a,{task_id:job.task_id,lease_token:job.lease_token,tool:'work_items.create',action_key:'studio-work-item',args:{title:content.slice(0,90),goal:content.slice(0,5000),acceptance:[]}});
   }
   if(action.tool==='notify')return {delivery:'在本次群聊回复中提醒'};
   if(action.tool==='device.status'&&!row.device_id&&draft.device_profile?.mode==='virtual')return {simulated:true,message:'虚拟设备样例',properties:draft.device_profile.mock_properties};
   if(action.tool!=='device.status'||!row.device_id)return {unavailable:true,message:'未连接此动作的执行器'};
   const c=await s.conversation(job.conversation_id,job.requester_id);
   const connected=await s.visibleAgent(row.device_id,job.requester_id,row.workspace_id);await s.canUse(connected,c,job.requester_id);
   // Do not relay a private snapshot to a wider group just because the requester owns it.
   const privateChat=c.kind==='direct'&&(await one(s.db,"SELECT COUNT(*) n FROM conversation_members cm JOIN principals p ON p.id=cm.principal_id WHERE cm.conversation_id=? AND p.kind='human'",c.id)).n===1;
   const scope=privateChat?assetScopeSql('r','resource'):"(r.scope='team' OR EXISTS(SELECT 1 FROM office_grants g WHERE r.scope='groups' AND g.kind='resource' AND g.entity_id=r.id AND g.conversation_id=?))";
   const args=privateChat?[job.requester_id,job.requester_id]:[c.id];
   const resources=await rows(s.db,`SELECT r.name,r.status,r.attributes,r.last_reported_at FROM office_resources r JOIN agents a ON a.id=r.agent_id AND a.enabled=1 WHERE r.agent_id=? AND r.workspace_id=? AND ${scope} LIMIT 8`,row.device_id,row.workspace_id,...args);
   return resources.length?{snapshots:resources.map(r=>({...r,attributes:JSON.parse(r.attributes)}))}:{unavailable:true,message:'当前会话没有可读取的设备状态'};
  };
  if(decision&&job.checkpoint?.approval){
   if(decision.approved!==true)return {status:'completed',reply:'已取消这项操作。'};
   const notes=[];
   for(const action of job.checkpoint.actions||[]){
    if(!draft.allowed_tools.includes(action.tool)||action.tool==='reply')continue;
    const outcome=await live(action);
    if(outcome.work_item)notes.push('已创建工作单「'+outcome.work_item.title+'」。');
    else if(outcome.unavailable)notes.push('该操作尚未配置执行器，请通过业务系统办理。');
    else notes.push(JSON.stringify(outcome).slice(0,700));
   }
   return {status:'completed',reply:'已记录确认。'+notes.join('')};
  }
  // Only accept event provenance created by the platform's automation engine.
  const automation=await one(s.db,`SELECT ar.trigger_data FROM automation_runs ar
   JOIN messages m ON ar.id=json_extract(m.metadata,'$.automation_run_id')
   JOIN tasks t ON t.message_id=m.id JOIN automation_rules r ON r.id=ar.rule_id
   WHERE t.id=? AND r.agent_id=? AND r.conversation_id=t.conversation_id AND r.workspace_id=t.workspace_id`,job.task_id,a.id);
  const source=automation?JSON.parse(automation.trigger_data).event:null;
  let event=null;
  if(source?.type==='schedule')event={type:'schedule',description:source.text,scheduled_at:source.scheduled_at};
  if(source?.type==='resource.state'){
   const target=await one(s.db,'SELECT agent_id FROM office_resources WHERE id=? AND workspace_id=?',source.id,row.workspace_id);
   if(!row.device_id||target?.agent_id!==row.device_id)return {status:'completed',reply:'这次事件来自未绑定的设备。'};
   event={type:'device_event',description:source.text,status:source.status,properties:source.attributes};
  }
  return runHarness(model,draft,{input:job.input.text,event,signal,live,override:config?await models.load(s,a.id):null});
 }
 return {route,execute};
}
