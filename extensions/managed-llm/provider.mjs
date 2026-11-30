import {functionRequest,functionResult} from '../agent-studio/wire.mjs';
import http from 'node:http';
import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {isIP,BlockList} from 'node:net';
import {ApiError} from '../../core/util.mjs';

const denied4=new BlockList(),denied6=new BlockList(),internal=new BlockList();
for(const [ip,n] of [['0.0.0.0',8],['169.254.0.0',16],['100.64.0.0',10],['168.63.129.16',32],['192.0.0.0',24],['198.18.0.0',15],['224.0.0.0',3]])denied4.addSubnet(ip,n,'ipv4');
for(const [ip,n] of [['::',96],['::ffff:0:0',96],['64:ff9b::',96],['64:ff9b:1::',48],['2002::',16],['2001::',32],['fe80::',10],['ff00::',8],['fd00:ec2::254',128]])denied6.addSubnet(ip,n,'ipv6');
for(const [ip,n] of [['10.0.0.0',8],['127.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]])internal.addSubnet(ip,n,'ipv4');
internal.addSubnet('fc00::',7,'ipv6');
function invalid(){throw new ApiError(400,'MODEL_URL_DENIED','模型地址无效或该网络地址不允许访问');}
function addressAllowed(address,deployment,protocol){
 const family=isIP(address)===4?'ipv4':'ipv6',loop=address==='::1';
 if(!loop&&(family==='ipv4'?denied4:denied6).check(address,family))invalid();
 const local=loop||internal.check(address,family);
 if(deployment==='cloud'&&local||protocol==='http:'&&!local)invalid();
}
export function validateModelUrl(rawUrl,deployment){
 let url;try{url=new URL(rawUrl);}catch{invalid();}
 const host=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
 if(!['cloud','intranet'].includes(deployment)||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||deployment==='cloud'&&url.protocol!=='https:'||/(^|\.)metadata\.google\.internal$/.test(host)||host==='metadata')invalid();
 if(isIP(host))addressAllowed(host,deployment,url.protocol);
 return url.href.replace(/\/+$/,'');
}
const errors={
 DNS:['域名解析失败','核对域名和开发服务器 DNS'],
 CONNECT:['无法连接模型服务','检查地址、端口、服务监听和网络路由'],
 AUTH:['模型服务拒绝授权','核对 API Key、Header 和模型权限'],
 NOT_FOUND:['接口或模型不存在','核对 Base URL、协议和模型名称'],
 RATE_LIMIT:['模型服务限流','稍后重试或检查配额'],
 TIMEOUT:['模型服务响应超时','检查节点负载、网络和超时设置'],
 REDIRECT:['模型服务要求重定向','直接填写最终模型接口地址'],
 INVALID_RESPONSE:['模型服务返回无效内容','检查模型协议或手动填写模型名称'],
 UPSTREAM:['模型服务返回错误','核对接口参数和服务端日志'],
 TLS:['TLS 证书校验失败','检查主机名和服务器信任链']
};
class ProviderError extends Error{
 constructor(code,status=0){super(errors[code][0]);this.code=code;this.status=status;this.suggestion=errors[code][1];}
}
export function cleanHeaders(input={}){
 if(input==null)return {};
 if(typeof input!=='object'||Array.isArray(input)||Object.keys(input).length>16)throw new ApiError(400,'MODEL_HEADERS','自定义 Header 格式不正确');
 const out=Object.create(null);
 for(const [key,value] of Object.entries(input)){
  if(!/^[a-zA-Z0-9-]{1,64}$/.test(key)||/^(host|cookie2?|set-cookie|authorization|content-.*|accept-encoding|connection|keep-alive|te|trailer|transfer-encoding|upgrade|expect|forwarded|via|proxy-.*|x-forwarded-.*|x-real-ip|x-original-url|x-rewrite-url)$/i.test(key)||typeof value!=='string'||!/^[\x20-\x7e]{1,4096}$/.test(value))throw new ApiError(400,'MODEL_HEADERS','自定义 Header 名称或值不允许');
  out[key.toLowerCase()]=value;
 }
 return out;
}
export function scrub(value,c){
 let result=String(value??'');for(const secret of [c.api_key,...Object.values(c.custom_headers||{})].filter(Boolean))result=result.replaceAll(secret,'[已隐藏]');
 return result.replace(/\b(?:sk-|zw_agent_)[\w-]{8,}|\bBearer\s+[\w.+/=-]+/gi,'[已隐藏]');
}
async function request(c,path,payload,timeout,signal){
 const url=new URL(validateModelUrl(c.base_url,c.deployment)+path),host=url.hostname.replace(/^\[|\]$/g,'');
 const headers={...cleanHeaders(c.custom_headers),accept:'application/json',...(payload?{'content-type':'application/json'}:{}),...(c.api_key?{authorization:'Bearer '+c.api_key}:{})};
 const timeoutSignal=AbortSignal.timeout(timeout),combined=signal?AbortSignal.any([signal,timeoutSignal]):timeoutSignal;
 // Resolve and validate in the socket's lookup callback; never resolve the host a second time.
 const pinnedLookup=(hostname,options,cb)=>lookup(hostname,{all:true,verbatim:true}).then(addresses=>{
  if(!addresses.length)throw Object.assign(Error(),{code:'ENOTFOUND'});
  for(const a of addresses)addressAllowed(a.address,c.deployment,url.protocol);
  if(options.all)cb(null,addresses);else cb(null,addresses[0].address,addresses[0].family);
 }).catch(e=>cb(e));
 if(isIP(host))addressAllowed(host,c.deployment,url.protocol);
 try{return await new Promise((resolve,reject)=>{
  const req=(url.protocol==='https:'?https:http).request(url,{method:payload?'POST':'GET',headers,agent:false,lookup:pinnedLookup,signal:combined},res=>{
   const status=res.statusCode;
   if(status<200||status>=300){res.destroy();reject(new ProviderError(status>=300&&status<400?'REDIRECT':[401,403].includes(status)?'AUTH':status===404?'NOT_FOUND':status===429?'RATE_LIMIT':'UPSTREAM',status));return;}
   const chunks=[];let size=0;
   res.on('error',reject);res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){reject(new ProviderError('INVALID_RESPONSE',status));res.destroy();}else chunks.push(chunk);});
   res.on('end',()=>{try{resolve({status,data:JSON.parse(Buffer.concat(chunks).toString())});}catch{reject(new ProviderError('INVALID_RESPONSE',status));}});
  });req.on('error',reject);req.end(payload?JSON.stringify(payload):undefined);
 });}catch(e){
  if(signal?.aborted)throw signal.reason;if(timeoutSignal.aborted)throw new ProviderError('TIMEOUT');
  if(e instanceof ProviderError||e instanceof ApiError)throw e;
  throw new ProviderError(['ENOTFOUND','EAI_AGAIN'].includes(e.code)?'DNS':/CERT|TLS|SELF_SIGNED/.test(e.code||'')?'TLS':'CONNECT');
 }
}
function query(c,system,user,max,temperature){
 if(!['responses','chat_completions'].includes(c.protocol))throw new ApiError(400,'MODEL_PROTOCOL','请选择模型协议');
 const opts={model:c.model_name,stream:false,...(temperature==null?{}:{temperature})};
 return c.protocol==='responses'?['/responses',{...opts,store:false,max_output_tokens:max,instructions:system,input:user}]:['/chat/completions',{...opts,max_tokens:max,messages:[{role:'system',content:system},{role:'user',content:user}]}];
}
function content(d){return d?.choices?.[0]?.message?.content||d?.output_text||(Array.isArray(d?.output)?d.output.filter(x=>x.type==='message').flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n'):undefined);}
// Service reads use the same address checks, socket-pinned DNS, redirect policy and size limit.
export function readServiceJson(config,path,signal,payload=null){return request(config,path,payload,8000,signal);}
export async function listModels(c){const {data}=await request(c,'/models',null,8000);if(!Array.isArray(data?.data))throw new ProviderError('INVALID_RESPONSE');return [...new Set(data.data.map(m=>m?.id).filter(id=>typeof id==='string'&&id.length<=200).map(id=>scrub(id,c)))].slice(0,100);}
export async function testModelConnection(c,{timeoutMs=15000}={}){
 const start=performance.now();let status=0;
 try{const r=await request(c,...query(c,'Reply OK.','ping',16),timeoutMs);status=r.status;
  if(r.data?.error||r.data?.status==='failed'||(!content(r.data)?.trim?.()&&!(c.protocol==='responses'&&r.data?.object==='response'&&r.data.status==='incomplete'&&r.data.incomplete_details?.reason==='max_output_tokens')))throw new ProviderError('INVALID_RESPONSE',status);
  return {ok:true,status,latency_ms:Math.round(performance.now()-start),model_echo:scrub(r.data.model||c.model_name,c).slice(0,200),error_code:null,error_message:null,suggestion:null};
 }catch(e){if(e instanceof ApiError)throw e;return {ok:false,status:e.status||0,latency_ms:Math.round(performance.now()-start),model_echo:null,error_code:e.code,error_message:e.message,suggestion:e.suggestion};}
}
export async function invokeModel(c,{systemPrompt,userPrompt,signal}){
 const cfg=c.runtime_config,r=await request(c,...query(c,systemPrompt,userPrompt,cfg.max_tokens,cfg.temperature),cfg.timeout_ms,signal);
 if(r.data?.error||['incomplete','failed','cancelled'].includes(r.data?.status))throw new ProviderError('INVALID_RESPONSE',r.status);
 const answer=content(r.data);if(typeof answer!=='string'||!answer.trim())throw new ProviderError('INVALID_RESPONSE',r.status);
 return scrub(answer.trim(),c);
}

// A single, explicitly selected structured action works on both supported wire protocols.
export async function invokeFunction(c,call){
 const [path,payload]=functionRequest(c,call);
 const {data}=await request(c,path,payload,c.runtime_config.timeout_ms,call.signal);
 return functionResult(data,call.name,c.protocol);
}
