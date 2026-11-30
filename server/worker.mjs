import {agentStudio} from '../extensions/agent-studio/service.mjs';
import {createGateway} from '../extensions/agent-studio/gateway.mjs';
import {functionRequest,functionResult} from '../extensions/agent-studio/wire.mjs';
import {managedLlmRuntime} from '../extensions/managed-llm/runtime.mjs';
async function workerModel(config,call){
 const [path,payload]=functionRequest(config,call),signal=AbortSignal.timeout(60000);
 const url=new URL(config.base_url);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Worker 模型网关需要 HTTPS 地址');
 const response=await fetch(url.href.replace(/\/+$/,'')+path,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.api_key,...config.custom_headers},body:JSON.stringify(payload),signal:call.signal?AbortSignal.any([call.signal,signal]):signal});
 if(!response.ok)throw Error('模型服务返回 HTTP '+response.status);
 return functionResult(await response.json(),call.name,config.protocol);
}
import {createPlatform} from '../core/platform.mjs';
import {referenceAgents,installReferenceAgents} from '../extensions/reference-agents.mjs';
import {embeddedRuntime} from '../runtime/embedded.mjs';
import {assets} from './generated-assets.mjs';
export default {async fetch(request,env,ctx){const pathname=new URL(request.url).pathname;if(!pathname.startsWith('/api/')){const asset=assets[pathname];return asset?new Response(asset.encoding==='base64'?Uint8Array.from(atob(asset.content),c=>c.charCodeAt(0)):asset.content,{headers:{'Content-Type':asset.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}}):new Response('Not found',{status:404});}if(!env.DB)return Response.json({error:{code:'DATABASE_UNAVAILABLE',message:'数据库绑定尚未就绪'}},{status:503});const studio=agentStudio(createGateway(env,workerModel));let platform;platform=createPlatform({db:env.DB,studio,fileStore:env.FILES?{put:(k,b)=>env.FILES.put(k,b),get:async k=>{const v=await env.FILES.get(k);return v?new Uint8Array(await v.arrayBuffer()):null;},delete:k=>env.FILES.delete(k)}:undefined,authMode:'sites',onWorkspaceReady:installReferenceAgents,authenticateUser:async req=>{const subject=req.headers.get('oai-authenticated-user-id');if(!subject)return null;let name=req.headers.get('oai-authenticated-user-full-name')||req.headers.get('oai-authenticated-user-email')?.split('@')[0]||'空间成员';if(req.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8')try{name=decodeURIComponent(name);}catch{}return platform.services.externalIdentity('sites:'+subject,name.slice(0,50));}});const response=await platform.fetch(request);const runtime=embeddedRuntime(platform.services,referenceAgents);ctx.waitUntil((async()=>{await platform.services.officePump();await runtime.pump();const jobs=managedLlmRuntime(platform.services,{studio});await jobs.pump();await jobs.drain();})().catch(e=>console.error('Runtime failed:',e.message)));return response;}};
