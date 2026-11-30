import {readFile} from 'node:fs/promises';
import {AgentClient} from '../../sdk/agent.mjs';

export async function printerAgentClient(env=process.env){
 const agentToken=env.ZW_AGENT_TOKEN||String(await readFile(env.ZW_AGENT_TOKEN_FILE||'.data/printer-agent.token','utf8')).trim();
 return new AgentClient({platformUrl:env.ZW_PLATFORM_URL||'http://127.0.0.1:4317',agentToken,sitesServiceToken:env.ZW_SITES_SERVICE_TOKEN});
}

export async function collectWindowsFacts(client,{signal,discover=false,reading='both'}={}){
 const query=async(reading)=>{
  try{return {data:await client.request('/api/agent/printer/read',{reading},signal)};}
  catch(error){
   if(signal?.aborted)throw error;
   return {error:{code:error.code||'WINDOWS_QUERY_FAILED',message:'Windows 打印服务查询失败（'+(error.code||'WINDOWS_QUERY_FAILED')+'）'}};
  }
 };
 const [status,toner]=await Promise.all([
  reading==='toner'?{}:query('status'),
  reading==='status'?{}:query('toner')
 ]);
 const s=status.data,t=toner.data;
 const online=typeof s?.online==='boolean'?s.online:null;
 const state=['idle','processing','stopped'].includes(s?.state)?s.state:'unknown';
 const reasons=Array.isArray(s?.reasons)?s.reasons.filter(v=>typeof v==='string').slice(0,24):[];
 const percent=t?.estimated_percent_remaining;
 const supplies=t?.supply==='black_toner'?[{name:'黑色碳粉',type:'toner',percent:Number.isFinite(percent)&&percent>=0&&percent<=100?percent:null}]:[];
 const needsAttention=state==='stopped'||s?.accepting_jobs===false||reasons.some(r=>/jam|media-empty|toner-empty|door-open/.test(r))||supplies.some(v=>v.percent===0);
 const device=s?{reachable:online===true,model:typeof s.printer==='string'?s.printer:null,state,
  status:online===false?'offline':online!==true?'unknown':needsAttention?'maintenance':state==='idle'?'available':state==='processing'?'busy':'unknown',
  acceptingJobs:typeof s.accepting_jobs==='boolean'?s.accepting_jobs:null,queuedJobs:Number.isSafeInteger(s.queued_jobs)&&s.queued_jobs>=0?s.queued_jobs:null,
  reasons,supplies,suppliesReported:supplies.length>0}:null;
 return {at:new Date().toISOString(),readOnly:true,printingPermitted:false,targetConfigured:true,targetUri:null,
  local:null,device,error:status.error||null,windows:{status:s?s.message:null,toner:t?t.message:null,tonerError:toner.error||null},
  discovery:discover?{method:'Windows 服务绑定的设备',candidates:device?.model?[{model:device.model}]:[]}:null};
}
