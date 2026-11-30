import {ApiError,fail,text} from '../../core/util.mjs';
import {readServiceJson,validateModelUrl} from '../managed-llm/provider.mjs';
import {redactSecrets} from '../steward/responses.mjs';

function validPath(path){
 return typeof path==='string'&&path.length<=250&&path.startsWith('/')&&/^[a-zA-Z0-9_./~-]+$/.test(path)&&!path.includes('//')&&!path.split('/').some(s=>s==='.'||s==='..')&&!/(?:^|[\/_.-])(?:print(?!\/(?:status|health|info)(?:\/|$))|submit|send|delete|cancel|restart|shutdown|execute|purchase|update|reset|start|stop|set)(?:[\/_.-]|$)/i.test(path);
}
export function readPath(path){
 if(!validPath(path))fail(400,'SERVICE_PATH','请输入接口文档中的只读 GET 路径，例如 /status。');
 return path;
}
export function queryName(name=''){
 if(!['','q','query','text','search','keyword'].includes(name))fail(400,'SERVICE_QUERY','此查询参数暂不支持');
 return name;
}
function canonical(raw){
 const value=text(raw,'服务地址',500);
 let u;try{u=new URL(value.includes('://')?value:'http://'+value);}catch{fail(400,'SERVICE_URL','服务地址格式有误');}
 if(u.username||u.password||u.search||u.hash||!validPath(u.pathname))fail(400,'SERVICE_URL','基础地址应只包含协议、主机、端口和服务前缀');
 return u.href.replace(/\/+$/,'');
}
function readRules(value=[]){
 if(!Array.isArray(value)||value.length>6)throw Error('每个服务预设最多可绑定六个附加查询');
 return value.map(rule=>{
  if(!Array.isArray(rule.keywords)||!rule.keywords.length||rule.keywords.length>12)throw Error('查询规则需要关键词');
  return {name:text(rule.name,'查询名称',40),path:readPath(rule.path),keywords:rule.keywords.map(k=>text(k,'匹配词',24).toLowerCase())};
 });
}
export function serviceCatalog(raw='[]'){
 let config;
 try{config=JSON.parse(raw||'[]');}catch{throw Error('ZW_SERVICE_PRESETS 应为 JSON 数组');}
 if(!Array.isArray(config))throw Error('ZW_SERVICE_PRESETS 应为 JSON 数组');
 const presets=config.map(item=>({
  name:text(item.name,'服务名称',32),url:canonical(item.url),category:item.category==='device'?'device':'business',
  path:item.path?readPath(item.path):'',queries:readRules(item.queries),
  ...(item.category==='device'&&item.adapter==='windows-printer'?{adapter:'windows-printer',...(item.printing===true?{printing:true}:{})}:{})
 }));
 return {presets,resolve(value){
  const base=canonical(value),preset=presets.find(x=>x.url===base);
  const deployment=preset?'intranet':'cloud';
  try{validateModelUrl(base,deployment);}catch{fail(400,'SERVICE_URL','公网服务请使用 HTTPS。内网服务由管理员在 ZW_SERVICE_PRESETS 中配置基础地址。');}
  return {base_url:base,deployment,preset};
 }};
}
const queryNames=['q','query','text','search','keyword'];
export function discoverOperations(doc){
 const choices=[];
 const add=(path,label,param='')=>{
  if(validPath(path)&&!choices.some(op=>op.path===path))choices.push({path,query_param:param,label:String(label||path).slice(0,85)});
 };
 for(const [path,route] of Object.entries(doc?.paths||{})){
  const op=route?.get;if(!op||!validPath(path))continue;
  const params=[...(Array.isArray(route.parameters)?route.parameters:[]),...(Array.isArray(op.parameters)?op.parameters:[])];
  if(params.some(p=>p?.$ref||p?.required&&!(p.in==='query'&&queryNames.includes(p.name))))continue;
  const q=params.find(p=>p?.in==='query'&&queryNames.includes(p.name)&&p.required)||params.find(p=>p?.in==='query'&&queryNames.includes(p.name));
  if(params.some(p=>p?.required&&p.name!==q?.name))continue;
  add(path,op.summary,q?.name||'');
 }
 // Some small device services publish a JSON index instead of an OpenAPI document.
 const endpoints=doc?.endpoints||doc?.routes;
 for(const [key,value] of Object.entries(endpoints&&typeof endpoints==='object'?endpoints:{})){
  const definition=typeof value==='object'&&value!==null?value:{};
  const declaration=[key,value].find(v=>typeof v==='string'&&/^GET +\//i.test(v));
  if(declaration)add(declaration.replace(/^GET +/i,''),definition.summary);
  if(definition.method?.toUpperCase?.()==='GET')add(definition.path,definition.summary);
 }
 return choices.slice(0,80);
}
const errorText={AUTH:'服务可达，需要有效的服务专用 Bearer Token。',NOT_FOUND:'未找到该接口，请核对只读路径。',REDIRECT:'服务返回了重定向，请填写最终服务地址。',TIMEOUT:'服务响应超时，请检查网络后重试。',INVALID_RESPONSE:'接口需要返回 JSON，请核对所选路径。',RATE_LIMIT:'服务请求过于频繁，请稍后重试。'};
// Only these fixed instructions can be sent to the printer's mixed read/write endpoint.
const printerReads=new Map([
 ['/v1/printer/status',{action:'status',instruction:'查询打印机状态'}],
 ['/v1/printer/toner',{action:'toner',instruction:'查询黑色碳粉余量'}]
]);
export async function readWindowsPrinterCommand(config,path,signal){
 const command=printerReads.get(path);
 if(!command)fail(400,'SERVICE_PATH','仅支持打印状态和碳粉查询。');
 const {status,data}=await readServiceJson(config,'/v1/commands',signal,{instruction:command.instruction});
 if(status!==200||data?.error||data?.ok===false||data?.success===false||data?.action!==command.action||typeof data.message!=='string'||!data.message.trim()){
  fail(502,'SERVICE_RESPONSE','打印服务没有返回与本次查询匹配的结果。');
 }
 return data;
}
export async function read(config,path,signal){
 try{
  if(config.preset?.adapter==='windows-printer'&&printerReads.has(path)){
   const data=await readWindowsPrinterCommand(config,path,signal);
   return data.message.trim();
  }
  const {data}=await readServiceJson(config,path,signal);
  if(data===null||data===undefined||typeof data==='object'&&!Array.isArray(data)&&(data.error||data.success===false||data.ok===false&&typeof data.message==='string'))fail(502,'SERVICE_RESPONSE','服务返回了业务错误，未取得可验证的结果。');
  return data;
 }catch(e){
  if(e instanceof ApiError||signal?.aborted)throw e;
  fail(502,'SERVICE_'+(e.code||'UNAVAILABLE'),errorText[e.code]||'无法读取服务，请检查地址、网络或服务状态。',e.status?{upstream_status:e.status}:undefined);
 }
}
export function renderResult(data,secret){
 const safe=s=>redactSecrets(secret?String(s).split(secret).join('[已隐藏]'):String(s));
 const sensitive=/password|passwd|credential|token|secret|api.?key|authorization|cookie|密钥|密码|凭证/i;
 function clean(value,depth){
  if(typeof value==='string')return safe(value).slice(0,1200);
  if(!value||typeof value!=='object')return value;
  if(depth>=5)return '…';
  if(Array.isArray(value))return value.slice(0,20).map(v=>clean(v,depth+1));
  return Object.fromEntries(Object.entries(value).slice(0,50).map(([k,v])=>[safe(k),sensitive.test(k)?'[已隐藏]':clean(v,depth+1)]));
 }
 const result=clean(data,0);
 if(typeof result==='string')return result||'服务返回了空字符串';
 return JSON.stringify(result,null,2).slice(0,10000);
}

export function renderReply(data,config){
 if(config.preset?.category==='device'&&data&&typeof data==='object'){
  const amount=data.estimated_percent_remaining;
  if(data.supply==='black_toner'&&Number.isFinite(amount)&&amount>=0&&amount<=100)return `黑色碳粉估计剩余 ${amount}%。`;
  if(typeof data.printer==='string'&&typeof data.online==='boolean'&&typeof data.state==='string'){
   const states=new Map([['idle','空闲'],['processing','正在打印'],['stopped','已停止']]);
   const label=v=>renderResult(v,config.api_key);
   const parts=[`${label(data.printer)}${data.online?' 在线':' 离线'}，当前状态为${states.get(data.state)||label(data.state)}`];
   if(Number.isInteger(data.queued_jobs)&&data.queued_jobs>=0)parts.push(`排队作业 ${data.queued_jobs} 个`);
   if(typeof data.accepting_jobs==='boolean')parts.push(data.accepting_jobs?'可接收新作业':'暂未接收新作业');
   if(Array.isArray(data.reasons)){
    const reasons=data.reasons.filter(v=>typeof v==='string'&&v!=='none').slice(0,6);
    if(reasons.length)parts.push('设备提示：'+reasons.map(label).join('、'));
   }
   return parts.join('。')+'。';
  }
 }
 return renderResult(data,config.api_key);
}
