import {secretaryAnswer} from './secretary.mjs';
import {rows} from '../../core/util.mjs';
import {petKey} from '../../core/companion.mjs';
import {loadOfficeTeamConfig} from '../office-team/config.mjs';
import {redactSecrets,createStewardModel} from '../steward/responses.mjs';

async function loadModel(){
 const {model}=await loadOfficeTeamConfig();
 return createStewardModel(model);
}
export function companionRuntime(services,{modelProvider=loadModel}={}){
 const {db,companion}=services,active=new Map();
 let scanning=false,closed=false,model,nextTick=0;
 async function execute(agent,signal){
  const job=await services.claimTask(agent);if(!job)return;
  const lease={task_id:job.task_id,lease_token:job.lease_token};
  const ctl=new AbortController(),combined=AbortSignal.any([signal,ctl.signal]);
  const pulse=setInterval(()=>services.heartbeat(agent,lease).catch(()=>ctl.abort()),job.heartbeat_interval_ms);
  const event=(type,payload)=>services.reportEvent(agent,{...lease,type,payload,event_id:crypto.randomUUID()});
  try{
   const uid=agent.owner_id,dm=job.conversation_id;
   if(job.requester_id!==uid||dm!=='pdm_'+uid)throw new Error('请在专属私聊或群内 @我的小智');
   const origin=await companion.source(job.task_id);
   await event('progress',{message:origin?'正在整理原群记录':'正在阅读你的消息'});
   model??=await modelProvider();
   await secretaryAnswer({services,model,job,uid,origin,event,signal:combined});
  }catch(error){
   if(signal.aborted||ctl.signal.aborted)return;
   console.error('小智任务失败',job.task_id,redactSecrets(error.stack||error.message));
   const message=error.code==='MODEL_HTTP_429'?'GPT6 当前限流，请稍后重试。':error.code==='MODEL_UNREACHABLE'?'当前无法连接 GPT6 服务，请稍后重试。':'小智暂时无法完成这次请求，请稍后重试。';
   await event('failed',{message:String(message||'小智暂时无法完成任务').slice(0,500)}).catch(()=>{});
  }finally{clearInterval(pulse);}
 }
 async function pump(){
  if(closed||scanning)return;scanning=true;
  try{
   if(Date.now()>=nextTick){nextTick=Date.now()+15000;await companion.secretary.tick();}
   const agents=await rows(db,`SELECT DISTINCT a.* FROM agents a JOIN tasks t ON t.agent_id=a.id WHERE a.handler_key=? AND a.enabled=1 AND t.status='queued'`,petKey);
   for(const a of agents){
    if(closed||active.has(a.id))continue;
    const ctl=new AbortController();
    const work=execute(a,ctl.signal).catch(e=>console.error('小智任务领取失败',e.code||e.name)).finally(()=>active.delete(a.id));
    active.set(a.id,{ctl,work});
   }
  }finally{scanning=false;}
 }
 async function close(){closed=true;for(const {ctl} of active.values())ctl.abort();await Promise.all([...active.values()].map(x=>x.work));}
 return {pump,close};
}
