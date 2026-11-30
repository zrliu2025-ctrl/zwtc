import {normalizeManifest} from '../../core/contracts.mjs';
import {createPrintPlanner,printCapability,printDocument} from '../printer/print.mjs';
import {body,changeStatement,fail,json,now,one,statement,text} from '../../core/util.mjs';
import {masterKey,encryptSecret,decryptSecret} from '../managed-llm/crypto.mjs';
import {discoverOperations,queryName,read,readPath,readWindowsPrinterCommand,renderReply,renderResult,serviceCatalog} from './connector.mjs';

const prefix='/api/service-agents';
function manifest(name,category,printing=false){
 return {schema_version:'1.0',version:'1.0.0',agent_key:'service.'+crypto.randomUUID(),name,
  description:'直接查询已接入服务并返回结果。',metadata:{category,icon:category==='device'?'device':'network'},
  capabilities:[{id:'service.read',name:'查询服务',effect:'read',input_schema:{type:'object',properties:{text:{type:'string',maxLength:16000}},required:['text'],additionalProperties:false},output_schema:{type:'object',properties:{content:{type:'string'},message:{type:'string'}},required:['content','message'],additionalProperties:false}},...(printing?[printCapability]:[])]};
}
function pathWithQuery(path,param,input){
 return param?path+'?'+new URLSearchParams([[param,text(input,'查询内容',2000)]]):path;
}
export function serviceAgents(databasePath,rawPresets,openCredentials,planPrint=createPrintPlanner()){
 const key=masterKey(databasePath),catalog=serviceCatalog(rawPresets);
 async function owned(s,uid,aid){
  const row=await one(s.db,'SELECT sc.*,a.workspace_id,a.owner_id,a.name FROM agent_service_connections sc JOIN agents a ON a.id=sc.agent_id WHERE a.id=? AND a.owner_id=?',aid,uid);
  if(!row)fail(404,'SERVICE_MISSING','找不到可管理的接口 Agent');await s.member(row.workspace_id,uid);return row;
 }
 function configuration(data,row){
  const target=catalog.resolve(data.url),secret=openCredentials(data).api_key||'';
  if(typeof secret!=='string'||secret.length>4096||/[^\x21-\x7e]/.test(secret))fail(400,'SERVICE_TOKEN','令牌含有空格或无效字符，请只填写令牌值。');
  const keep=row?.token_enc&&!secret&&!data.clear_token;
  if(keep&&row.base_url!==target.base_url)fail(400,'SERVICE_TOKEN_SCOPE','更换服务地址时请重新填写令牌，或选择清除原令牌。');
  return {...target,api_key:keep?decryptSecret(row.token_enc,key):secret};
 }
 async function route(s,user,req,url){
  const action=url.pathname.slice(prefix.length+1),uid=user.id;
  if(req.method==='GET'&&action==='presets'){
   await s.workspaceFor(uid,url.searchParams.get('workspace_id'));return json({presets:catalog.presets});
  }
  if(req.method==='GET'&&/^agt_[a-zA-Z0-9]+$/.test(action)){
   const r=await owned(s,uid,action);
   return json({queries:JSON.parse(r.read_rules),name:r.name,url:r.base_url,path:r.read_path,query_param:r.query_param,has_token:!!r.token_enc,verified_at:r.verified_at});
  }
  if(action==='confirm-print'&&req.method==='POST'){
   const d=await body(req);
   const t=await one(s.db,"SELECT * FROM tasks WHERE id=? AND requested_by=? AND capability_id='printer.print' AND effect='external_write'",d.task_id,uid);
   if(!t)fail(404,'PRINT_TASK','找不到你发起的打印任务');
   await s.conversation(t.conversation_id,uid);
   const previous=JSON.parse(t.output||'null');
   if(t.status==='completed'&&previous?.confirmation==='requester')return json({status:'completed',deduplicated:true});
   const saved=JSON.parse(t.checkpoint||'{}');
   if(t.status!=='waiting_external'||t.effect_status!=='unknown'||!saved?.submitting||d.revision!==t.revision)fail(409,'PRINT_CHANGED','打印任务状态已变更，请刷新后核对。');
   const remoteId=saved.remoteId||null;
   const title=saved.plan?.title||'PDF',direction={landscape:'横向',portrait:'纵向',auto:'自动方向'}[saved.plan?.orientation];
   const message='发起人已现场确认《'+title+'》出纸（'+direction+'，'+saved.plan.copies+' 份）。'+(remoteId?'Windows 作业编号 '+remoteId+'。':'');
   const output={message,content:message,confirmation:'requester',remoteId},payload={output,confirmed_by:uid,source:'physical_observation'};
   const key='print-confirmed-by-requester',at=now(),guard='EXISTS(SELECT 1 FROM tasks WHERE id=? AND last_event_key=?)';
   const result=await s.db.batch([
    statement(s.db,"UPDATE tasks SET status='completed',effect_status='reported_confirmed',waiting=NULL,output=?,updated_at=?,revision=revision+1,last_event_key=? WHERE id=? AND revision=? AND status='waiting_external' AND effect_status='unknown'",[JSON.stringify(output),at,key,t.id,t.revision]),
    statement(s.db,"INSERT OR IGNORE INTO task_events(task_id,event_key,fingerprint,type,payload,created_at) SELECT ?,?,?,'completed',?,? WHERE "+guard,[t.id,key,key,JSON.stringify(payload),at,t.id,key]),
    statement(s.db,"INSERT OR IGNORE INTO messages(id,conversation_id,sender_id,text,kind,metadata,created_at) SELECT ?,?,?,?,'task_output',?,? WHERE "+guard,['msg-'+t.id+'-'+key,t.conversation_id,t.agent_id,message,JSON.stringify({task_id:t.id,artifact_task_id:t.id}),at,t.id,key]),
    statement(s.db,"INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,type,entity_id,created_at) SELECT ?,?,?,'task.completed',?,? WHERE "+guard,[t.id+'-'+key,t.workspace_id,t.conversation_id,t.id,at,t.id,key]),
    ...s.office.signalStatements(t,key),...s.office.taskEventStatements(t,'completed',payload,key)
   ]);
   if(!result[0].meta.changes)fail(409,'PRINT_CHANGED','结果已更新，请刷新查看。');
   return json({status:'completed',remoteId});
  }
  if(action==='enable-print'&&req.method==='POST'){
   const d=await body(req),row=await owned(s,uid,d.agent_id);
   const preset=catalog.resolve(row.base_url).preset;
   if(preset?.adapter!=='windows-printer'||!preset.printing)fail(403,'PRINT_DISABLED','请先在设备预设中启用实体打印');
   const agent=await one(s.db,'SELECT a.*,v.manifest FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.version=a.version WHERE a.id=?',d.agent_id);
   if(agent.runtime!=='service_api'&&!(agent.runtime==='pull'&&agent.agent_key==='device.hp-office-printer'))fail(400,'PRINT_AGENT','仅支持已绑定的打印机助手');
   const current=JSON.parse(agent.manifest);
   if(current.capabilities.some(c=>c.id===printCapability.id))return json({version:agent.version});
   const parts=agent.version.split('.').map(Number);
   const version=[parts[0],parts[1],parts[2]+1].join('.');
   const next=normalizeManifest({...current,version,description:'查询设备、按聊天要求排版文稿和打印 PDF。',capabilities:[...current.capabilities,printCapability]});
   await s.db.batch([
    statement(s.db,'INSERT OR IGNORE INTO agent_versions(agent_id,version,manifest,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM agents WHERE id=? AND version=?)',[agent.id,version,JSON.stringify(next),now(),agent.id,agent.version]),
    statement(s.db,'UPDATE agents SET version=?,description=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM agent_versions WHERE agent_id=? AND version=? AND manifest=?)',[version,next.description,agent.id,agent.version,agent.id,version,JSON.stringify(next)]),
    changeStatement(s.db,{workspaceId:row.workspace_id,audienceUserId:agent.scope==='private'?uid:null,type:'agent.updated',entityId:agent.id})
   ]);
   const published=await one(s.db,'SELECT v.manifest FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.version=a.version WHERE a.id=?',agent.id);
   if(!JSON.parse(published.manifest).capabilities.some(c=>c.id===printCapability.id&&c.effect==='external_write'))fail(409,'SERVICE_CONFLICT','助手版本已更新，请重试');
   return json({version});
  }
  if(action==='bind-printer'&&req.method==='POST'){
   const d=await body(req);
   const agent=await one(s.db,"SELECT id,workspace_id FROM agents WHERE id=? AND owner_id=? AND runtime='pull' AND agent_key='device.hp-office-printer'",d.agent_id,uid);
   if(!agent)fail(404,'PRINTER_AGENT','找不到可管理的惠普打印机助手');
   await s.member(agent.workspace_id,uid);
   const config=configuration(d,null);
   const path='/v1/printer/status';
   const rules=config.preset?.queries.filter(rule=>rule.path==='/v1/printer/toner');
   if(config.preset?.adapter!=='windows-printer'||config.preset.path!==path||!rules?.length||!config.api_key)fail(400,'PRINTER_BINDING','请选择包含状态和碳粉查询的 Windows 打印服务，并提供令牌');
   await read(config,path,req.signal);await read(config,'/v1/printer/toner',req.signal);
   const result=await s.db.batch([statement(s.db,'INSERT INTO agent_service_connections(agent_id,base_url,read_path,query_param,read_rules,token_enc,verified_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(agent_id) DO NOTHING',[agent.id,config.base_url,path,'',JSON.stringify(rules),encryptSecret(config.api_key,key),now()])]);
   if(!result[0].meta.changes)fail(409,'SERVICE_CONFLICT','该助手已有绑定，请管理现有连接。');
   return json({agent_id:agent.id},201);
  }
  if(req.method!=='POST'||!['discover','verify','connect'].includes(action))fail(404,'SERVICE_ROUTE','服务接入接口不存在');
  const d=await body(req),row=d.agent_id?await owned(s,uid,d.agent_id):null,w=await s.workspaceFor(uid,row?.workspace_id||d.workspace_id);
  if(action==='connect'&&row&&d.verified_at!==row.verified_at)fail(409,'SERVICE_CONFLICT','配置已更新，请重新打开。');
  const config=configuration(d,row);
  if(action==='discover'){
   for(const docPath of ['/openapi.json','/']){
    try{
     const doc=await read(config,docPath,req.signal);
     const ops=discoverOperations(doc);
     if(docPath==='/'&&!ops.length&&doc&&typeof doc==='object'&&['status','state','healthy','supplies'].some(k=>Object.hasOwn(doc,k)))ops.push({path:'/',query_param:'',label:'读取服务状态'});
     if(ops.length)return json({operations:ops.map(op=>({...op,label:renderResult(op.label,config.api_key)}))});
    }catch(e){if(!['SERVICE_NOT_FOUND','SERVICE_INVALID_RESPONSE'].includes(e.code))throw e;}
   }
   return json({operations:[]});
  }
  const path=readPath(d.path),param=queryName(d.query_param),sample=d.sample||'',result=await read(config,pathWithQuery(path,param,sample),req.signal);
  const rules=!param&&config.preset?.path===path?config.preset.queries.filter(rule=>rule.path!==path):[];
  // A preset is ready only once its primary read and every advertised extra read succeeds.
  for(const rule of rules)await read(config,rule.path,req.signal);
  const stamp=now();
  if(action==='verify')return json({preview:renderResult(result,config.api_key),queries:rules.map(r=>r.name),verified_at:stamp});
  const encrypted=encryptSecret(config.api_key,key);
  if(row){
   const updated=Math.max(stamp,row.verified_at+1);
   const writes=await s.db.batch([statement(s.db,'UPDATE agent_service_connections SET base_url=?,read_path=?,query_param=?,read_rules=?,token_enc=?,verified_at=? WHERE agent_id=? AND verified_at=?',[config.base_url,path,param,JSON.stringify(rules),encrypted,updated,row.agent_id,row.verified_at])]);
   if(!writes[0].meta.changes)fail(409,'SERVICE_CONFLICT','配置已更新，请重新打开。');
   return json({agent_id:row.agent_id,verified_at:updated});
  }
  const name=text(d.name,'Agent 名称',32);
  if(config.api_key&&name.includes(config.api_key))fail(400,'SERVICE_NAME','请从 Agent 名称中移除令牌。');
  const registered=await s.registerAgent(uid,w.id,manifest(name,config.preset?.category||'business',config.preset?.printing===true),{runtime:'service_api',scope:'private',configStatement:aid=>statement(s.db,'INSERT INTO agent_service_connections(agent_id,base_url,read_path,query_param,read_rules,token_enc,verified_at) VALUES(?,?,?,?,?,?,?)',[aid,config.base_url,path,param,JSON.stringify(rules),encrypted,stamp])});
  return json({agent_id:registered.agent_id,verified_at:stamp},201);
 }
 async function execute(s,agent,job,signal){
  const row=await one(s.db,'SELECT * FROM agent_service_connections WHERE agent_id=?',agent.id);
  if(!row)fail(404,'SERVICE_MISSING','此 Agent 尚未配置服务连接');
  const config={...catalog.resolve(row.base_url),api_key:decryptSecret(row.token_enc,key)};
  const question=String(job.input.text||'').toLowerCase();
  const rule=JSON.parse(row.read_rules).find(r=>r.keywords.some(word=>question.includes(word)));
  if(!rule&&config.preset?.adapter==='windows-printer'&&row.read_path==='/v1/printer/status'&&!row.query_param&&!/状态|在线|离线|空闲|忙|队列|排队|就绪|可用|能.*打印|能用|怎么样|status|online|queue/i.test(question)){
   const message='当前支持查询打印机状态和黑色碳粉余量。可以问“打印机在线吗？”或“碳粉还剩多少？”';
   return {message,content:message};
  }
  const path=rule?readPath(rule.path):pathWithQuery(readPath(row.read_path),queryName(row.query_param),job.input.text);
  const value=await read(config,path,signal);
  const message=renderReply(value,config);
  return {message,content:message};
 }
 async function printerReading(s,agent,reading,signal){
  if(reading!=='status'&&reading!=='toner')fail(400,'PRINTER_READING','仅支持状态和碳粉查询');
  if(agent.runtime!=='pull'||agent.agent_key!=='device.hp-office-printer')fail(403,'PRINTER_BINDING','此助手未绑定 Windows 打印服务');
  const row=await one(s.db,'SELECT * FROM agent_service_connections WHERE agent_id=?',agent.id);
  if(!row)fail(403,'PRINTER_BINDING','此助手未绑定 Windows 打印服务');
  const target=catalog.resolve(row.base_url);
  const path='/v1/printer/'+reading;
  if(target.preset?.adapter!=='windows-printer'||row.read_path!=='/v1/printer/status'||row.query_param||
     (reading==='toner'&&!JSON.parse(row.read_rules).some(rule=>rule.path===path))){
   fail(403,'PRINTER_BINDING','该连接未向此助手开放所选查询');
  }
  const config={...target,api_key:decryptSecret(row.token_enc,key)};
  let data;
  try{data=await readWindowsPrinterCommand(config,path,signal);}
  catch(error){
   if(signal?.aborted)throw error;
   fail(502,'PRINTER_UPSTREAM','Windows 打印服务未返回有效的'+(reading==='status'?'状态':'碳粉')+'读数');
  }
  const safe=value=>renderResult(value,config.api_key);
  const reply={action:reading,message:safe(data.message)};
  if(reading==='toner')return {...reply,supply:data.supply==='black_toner'?'black_toner':null,estimated_percent_remaining:Number.isFinite(data.estimated_percent_remaining)?data.estimated_percent_remaining:null};
  return {...reply,printer:typeof data.printer==='string'?safe(data.printer):null,online:typeof data.online==='boolean'?data.online:null,
   state:['idle','processing','stopped'].includes(data.state)?data.state:'unknown',accepting_jobs:typeof data.accepting_jobs==='boolean'?data.accepting_jobs:null,
   queued_jobs:Number.isSafeInteger(data.queued_jobs)?data.queued_jobs:null,reasons:Array.isArray(data.reasons)?data.reasons.filter(v=>typeof v==='string').slice(0,24).map(safe):[]};
 }
 async function print(s,agent,job,hooks){
  if(job.capability?.effect!=='external_write'||job.capability_id!=='printer.print')fail(403,'PRINT_CAPABILITY','该任务没有打印权限');
  const connection=async()=>{
   const row=await one(s.db,'SELECT sc.* FROM agent_service_connections sc JOIN agents a ON a.id=sc.agent_id WHERE sc.agent_id=? AND a.enabled=1',agent.id);
   if(!row)fail(404,'PRINT_CONNECTION','打印机连接已停用');
   const target=catalog.resolve(row.base_url);
   if(!target.preset?.printing||target.preset.adapter!=='windows-printer')fail(403,'PRINT_DISABLED','此设备未开放实体打印');
   return {...target,api_key:decryptSecret(row.token_enc,key)};
  };
  const loadPdf=async file=>{
   const url=new URL('http://localhost/api/agent/files/'+encodeURIComponent(file.id));
   url.searchParams.set('task_id',job.task_id);url.searchParams.set('version',String(file.version));
   const response=await s.office.agentRoute(agent,new Request(url,{headers:{'x-task-lease':job.lease_token}}),url);
   if(!response?.ok)fail(403,'PRINT_FILE','无法读取本任务已授权的 PDF 附件');
   return new Uint8Array(await response.arrayBuffer());
  };
  const previousJob=async id=>{
   const row=await one(s.db,"SELECT checkpoint,output FROM tasks WHERE agent_id=? AND conversation_id=? AND requested_by=? AND capability_id='printer.print' AND json_extract(checkpoint,'$.remoteId') IS NOT NULL AND (? IS NULL OR json_extract(checkpoint,'$.remoteId')=?) ORDER BY created_at DESC LIMIT 1",agent.id,job.conversation_id,job.requester_id,id||null,id||null);
   const saved=row&&JSON.parse(row.checkpoint);
   return /^[a-f0-9]{32}$/.test(saved?.remoteId)?{...saved,confirmedByRequester:JSON.parse(row.output||'null')?.confirmation==='requester'}:null;
  };
  return printDocument({job,planner:planPrint,connection,loadPdf,previousJob,...hooks});
 }
 return {route,execute,printerReading,print};
}
