import {createHash} from 'node:crypto';
import {fail,one,statement,json,body,stable,now,id} from '../../core/util.mjs';
import {normalizeManifest} from '../../core/contracts.mjs';
import {presets,styles,runtimeDefaults,composeSystemPrompt} from '../../web/agent-llm-form.js';
import {encryptSecret,decryptSecret,maskSecret,masterKey,transportKeys} from './crypto.mjs';
import {validateModelUrl,cleanHeaders,listModels,testModelConnection,invokeFunction} from './provider.mjs';

function bad(message){fail(400,'MODEL_CONFIG',message);}
function choice(v,allowed,label){if(!allowed.includes(v))bad('请选择有效的'+label);return v;}
function str(v,max,label,required=false){if(typeof v!=='string'||v.length>max||required&&!v.trim())bad(label+'格式不正确');return v.trim();}
function bool(v,label){if(typeof v!=='boolean')bad(label+'须为开关值');return v;}
function normalize(d,needModel){
 const deployment=choice(d.deployment,['cloud','intranet'],'接入来源'),protocol=choice(d.protocol,['responses','chat_completions'],'协议');
 const p=d.persona_config||{},cfg={...runtimeDefaults,...d.runtime_config};
 for(const [k,min,max] of [['temperature',0,1.5],['max_tokens',64,16384],['timeout_ms',5000,120000],['history_limit',0,150],['context_char_budget',2000,60000]]){
  if(!Number.isFinite(cfg[k])||cfg[k]<min||cfg[k]>max||k!=='temperature'&&!Number.isInteger(cfg[k]))bad(k+' 超出允许范围');
 }
 for(const k of ['require_citations','inject_guard','auto_save_long_output'])bool(cfg[k],k);
 const persona={mode:choice(p.mode??'simple',['simple','advanced'],'配置模式'),preset:choice(p.preset??'office',Object.keys(presets),'定位'),style:choice(p.style??'concise',Object.keys(styles),'风格'),extra_instructions:str(p.extra_instructions??'',3000,'补充要求'),custom_prompt:bool(p.custom_prompt??false,'提示词模式')};
 if(!Array.isArray(p.prompts??[])||(p.prompts||[]).length>3)bad('快捷示例最多 3 条');
 persona.prompts=(p.prompts||[]).map(v=>str(v,500,'快捷示例'));persona.system_prompt=persona.custom_prompt?str(p.system_prompt,8000,'系统提示词',true):composeSystemPrompt(persona);
 return {deployment,protocol,base_url:validateModelUrl(str(d.base_url,2000,'Base URL',true),deployment),model_name:str(d.model_name??'',200,'模型名称',needModel),persona_config:persona,runtime_config:Object.fromEntries(Object.keys(runtimeDefaults).map(k=>[k,cfg[k]]))};
}
const connectionId=c=>createHash('sha256').update(stable([c.deployment,c.protocol,c.base_url,c.model_name,c.api_key,c.custom_headers])).digest('hex');
const toolAllow=new Set(['conversation.read','files.search','files.read','knowledge.search','files.create','work_items.create']);
function validateManifest(input,c){
 const m=normalizeManifest(input),cap=m.capabilities[0];
 if(m.capabilities.length!==1||cap.id!=='llm.respond'||cap.platform_actions?.length||cap.data_tools?.some(t=>!toolAllow.has(t))||cap.effect==='external_write')bad('请选择托管对话支持的能力');
 for(const secret of [c.api_key,...Object.values(c.custom_headers)].filter(v=>v&&v.length>=4)){
  if(stable([m,c.model_name,c.persona_config,c.base_url]).includes(secret))bad('请从公开清单和模型名中移除凭证');
 }
 return m;
}
export function managedConfig(databasePath,{probeTimeout=15000}={}){
 const key=masterKey(databasePath),verified=new Map(),rates=new Map();let transport;
 function prune(map,stamp){for(const [k,v] of map)if(v.expires<=stamp)map.delete(k);}
 function limit(uid){
  const stamp=now();prune(rates,stamp);prune(verified,stamp);
  const bucket=rates.get(uid)||{expires:stamp+60000,count:0};rates.set(uid,bucket);
  if(++bucket.count>15)fail(429,'PROBE_RATE_LIMIT','模型探测较频繁，请一分钟后再试');
 }
 async function entry(s,uid,id){
  const a=await one(s.db,'SELECT * FROM agents WHERE id=?',id);
  if(!a)fail(404,'AGENT_NOT_FOUND','Agent 不存在');await s.member(a.workspace_id,uid);
  if(a.owner_id!==uid)fail(403,'AGENT_OWNER_REQUIRED','只有维护者可以访问模型配置');
  if(a.runtime!=='managed_llm')bad('此 Agent 未使用托管模型');
  return {a,row:await one(s.db,'SELECT * FROM agent_model_configs WHERE agent_id=?',id)};
 }
 function publicConfig(r){return {deployment:r.deployment,protocol:r.protocol,base_url:r.base_url,model_name:r.model_name,has_api_key:!!r.api_key_enc,api_key_hint:r.api_key_hint,has_custom_headers:!!r.custom_headers_enc,persona_config:JSON.parse(r.persona_config),runtime_config:JSON.parse(r.runtime_config),last_verified_at:r.last_verified_at,updated_at:r.updated_at};}
 function prepare(d,row,needModel=true){
  if(!d||typeof d!=='object')bad('缺少模型配置');
  const stored=row?publicConfig(row):{};
  const c=normalize({...stored,...d,persona_config:{...stored.persona_config,...d.persona_config},runtime_config:{...stored.runtime_config,...d.runtime_config}},needModel);
  const secrets=openCredentials(d);
  const supplied=str(secrets.api_key??'',8000,'API Key');
  const headers=secrets.custom_headers==null?null:cleanHeaders(secrets.custom_headers);
  if(row&&new URL(row.base_url).origin!==new URL(c.base_url).origin&&(row.api_key_enc&&!supplied||row.custom_headers_enc&&headers===null))bad('更换服务地址时请重新输入凭证或清除原 Header');
  if(/[\r\n]/.test(supplied)||/[^\x20-\x7e]/.test(supplied))bad('API Key 含非法字符');
  c.api_key=supplied||decryptSecret(row?.api_key_enc,key);c.custom_headers=headers??JSON.parse(decryptSecret(row?.custom_headers_enc,key)||'{}');
  return c;
 }
 function values(c,row,uid){
  const digest=connectionId(c),record=verified.get(uid+digest);
  const at=record&&record.expires>now()?record.at:row&&digest===connectionId(prepare({},row))?row.last_verified_at:null;
  return [c.deployment,c.protocol,c.base_url,c.model_name,row&&c.api_key===decryptSecret(row.api_key_enc,key)?row.api_key_enc:encryptSecret(c.api_key,key),maskSecret(c.api_key),Object.keys(c.custom_headers).length?encryptSecret(JSON.stringify(c.custom_headers),key):null,JSON.stringify(c.persona_config),JSON.stringify(c.runtime_config),at,Math.max(now(),(row?.updated_at||0)+1)];
 }
 const columns='deployment,protocol,base_url,model_name,api_key_enc,api_key_hint,custom_headers_enc,persona_config,runtime_config,last_verified_at,updated_at';
 async function create(s,uid,wid,d){
  const c=prepare(d.llm_config),m=validateManifest(d.manifest,c),params=values(c,null,uid);
  const result=await s.registerAgent(uid,wid,m,{runtime:'managed_llm',scope:d.scope??'private',groups:d.groups??[],member_ids:d.member_ids??[],configStatement:aid=>statement(s.db,'INSERT INTO agent_model_configs(agent_id,'+columns+') VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[aid,...params])});
  return {agent_id:result.agent_id,runtime:'managed_llm',workspace_id:wid};
 }
 async function route(s,user,req,url){
  const uid=user.id,path=url.pathname;
  if(path==='/api/agents/model-public-key'&&req.method==='GET')return json({jwk:(transport||=transportKeys()).jwk});
  if(['/api/agents/list-models','/api/agents/test-model'].includes(path)&&req.method==='POST'){
   limit(uid);const d=await body(req),row=d.agent_id?(await entry(s,uid,d.agent_id)).row:null,list=path.endsWith('list-models'),c=prepare(d.llm_config??d,row,!list);
   if(list){try{return json({ok:true,models:await listModels(c)});}catch(e){if(e.code==='MODEL_URL_DENIED')throw e;return json({ok:false,models:[],error_message:'无法获取模型列表，可手动填写。'+(e.suggestion||'')});}}
   const result=await testModelConnection(c,{timeoutMs:probeTimeout});
   if(result.ok){const at=now();verified.set(uid+connectionId(c),{at,expires:at+15*60000});if(row&&connectionId(prepare({},row))===connectionId(c))await statement(s.db,'UPDATE agent_model_configs SET last_verified_at=? WHERE agent_id=? AND updated_at=?',[at,row.agent_id,row.updated_at]).run();}
   return json(result);
  }
  const examples=path.match(/^\/api\/agents\/([^/]+)\/model-examples$/);
  if(examples&&req.method==='GET'){
   const c=await s.conversation(url.searchParams.get('conversation_id')||'',uid);
   const a=await s.visibleAgent(examples[1],uid,c.workspace_id);await s.canUse(a,c,uid);
   if(a.runtime!=='managed_llm'||!a.enabled||!await one(s.db,'SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?',c.id,a.id))fail(403,'AGENT_UNAVAILABLE','此 Agent 无法在当前会话调用');
   const saved=await one(s.db,'SELECT persona_config FROM agent_model_configs WHERE agent_id=?',a.id);
   return json({examples:JSON.parse(saved.persona_config).prompts});
  }
  const match=path.match(/^\/api\/agents\/([^/]+)\/model-config$/);if(!match)return null;
  const {a,row}=await entry(s,uid,match[1]);if(req.method==='GET')return json(publicConfig(row));
  if(req.method!=='POST')fail(405,'METHOD','请使用 GET 或 POST');
  const d=await body(req),c=prepare(d.llm_config??d,row),old=JSON.parse((await one(s.db,'SELECT manifest FROM agent_versions WHERE agent_id=? AND version=?',a.id,a.version)).manifest);
  const m=validateManifest(d.manifest??old,c);
  if(m.agent_key!==a.agent_key||m.name!==a.name)bad('名称和标识不能变更');
  if(d.updated_at!=null&&d.updated_at!==row.updated_at)fail(409,'CONFIG_CHANGED','配置已被修改，请重新打开');
  const changed=stable({...m,version:old.version})!==stable(old)||m.version!==old.version;
  if(changed&&m.version===old.version){const v=a.version.split('.').map(Number);v[2]++;m.version=v.join('.');}
  const params=values(c,row,uid),guard='EXISTS(SELECT 1 FROM agent_model_configs WHERE agent_id=? AND updated_at=?)',previous=[a.id,row.updated_at],writes=[];
  if(changed){
   if(await one(s.db,'SELECT 1 FROM agent_versions WHERE agent_id=? AND version=?',a.id,m.version))fail(409,'VERSION_EXISTS','能力版本已存在');
   writes.push(statement(s.db,'INSERT INTO agent_versions(agent_id,version,manifest,created_at) SELECT ?,?,?,? WHERE '+guard,[a.id,m.version,JSON.stringify(m),now(),...previous]));
   writes.push(statement(s.db,'UPDATE agents SET version=?,description=?,metadata=? WHERE id=? AND '+guard,[m.version,m.description,JSON.stringify(m.metadata),a.id,...previous]));
  }
  writes.push(statement(s.db,'UPDATE agent_model_configs SET '+columns.split(',').map(k=>k+'=?').join(',')+' WHERE agent_id=? AND updated_at=?',[...params,...previous]));
  const notify=statement(s.db,"INSERT INTO changes(id,workspace_id,audience_user_id,type,entity_id,created_at) SELECT ?,?,?,'agent.updated',?,? WHERE changes()=1",[id('chg'),a.workspace_id,a.scope==='private'?uid:null,a.id,now()]);
  const results=await s.db.batch([...writes,notify]);
  if(!results[writes.length-1].meta.changes)fail(409,'CONFIG_CHANGED','配置已更新，请重新打开');
  return json({ok:true,version:m.version});
 }
 async function load(s,aid){const r=await one(s.db,'SELECT * FROM agent_model_configs WHERE agent_id=?',aid);return prepare({},r);}
 async function bindStudio(s,uid,aid,data){
  const row=await one(s.db,'SELECT * FROM agent_model_configs WHERE agent_id=?',aid);
  const c=prepare(data,row);
  limit(uid);
  const probe=await testModelConnection(c,{timeoutMs:probeTimeout});
  if(!probe.ok)bad(probe.error_message+'。'+probe.suggestion);
  try{
   const answer=await invokeFunction(c,{name:'verify_connection',parameters:{type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false},instructions:'Call verify_connection with ok=true.',input:{check:'structured response'}});
   if(answer?.ok!==true)bad('模型未通过结构化调用测试');
  }catch{bad('此连接无法完成函数调用，请核对模型与协议。');}
  verified.set(uid+connectionId(c),{at:now(),expires:now()+900000});
  const params=values(c,row,uid);
  await statement(s.db,'INSERT INTO agent_model_configs(agent_id,'+columns+') VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET '+columns.split(',').map(k=>k+'=excluded.'+k).join(','),[aid,...params]).run();
 }
 function openCredentials(d){return d.secret_box?(transport||=transportKeys()).open(d.secret_box):d;}
 return {create,route,load,bindStudio,openCredentials};
}
