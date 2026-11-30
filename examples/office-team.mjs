import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {AgentClient} from '../sdk/agent.mjs';
import {writePrivateJson} from '../extensions/steward/config.mjs';
import {createStewardModel} from '../extensions/steward/responses.mjs';
import {loadOfficeTeamConfig} from '../extensions/office-team/config.mjs';
import {createOfficeTeamService} from '../extensions/office-team/agent.mjs';

import {createPaperReader} from '../extensions/paper-reader/reader.mjs';

const paperReader=process.argv.includes('--paper-reader');
const config=await loadOfficeTeamConfig(process.env,{paperReader}),setup=JSON.parse(await readFile(config.setupFile,'utf8')),controller=new AbortController();
const model=createStewardModel({...config.model,onStatus:status=>writePrivateJson(join(config.stateDirectory,'provider-status.json'),status)});
// One model queue per worker process; task leases belong to individual registered identities.
let tail=Promise.resolve();
const queuedModel={respond:(input,signal)=>{const work=tail.then(()=>{if(signal?.aborted)throw new Error('任务已取消');return model.respond(input,signal);});tail=work.catch(()=>{});return work;}};
const workers=[];
for(const agent of setup.agents){
 const token=String(await readFile(agent.token_file,'utf8')).trim(),client=new AgentClient({platformUrl:config.platformUrl,agentToken:token,sitesServiceToken:process.env.ZW_SITES_SERVICE_TOKEN});
 workers.push({agent,client,service:(paperReader?createPaperReader:createOfficeTeamService)({client,model:queuedModel})});
}
let timer,heartbeatJob;
async function heartbeat(){if(controller.signal.aborted)return;if(heartbeatJob)return heartbeatJob;heartbeatJob=(async()=>{const states=await Promise.all(workers.map(async({agent,client})=>{try{await client.request('/api/agent/heartbeat',{},controller.signal);return {id:agent.id,name:agent.name,connected:true};}catch{return {id:agent.id,name:agent.name,connected:false};}}));await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),running:true,model:config.model.model,agents:states});})().finally(()=>heartbeatJob=null);return heartbeatJob;}
process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
console.log(workers.map(w=>w.agent.name).join('、')+' 已启动 · '+config.model.model);
try{await heartbeat();timer=setInterval(()=>heartbeat().catch(()=>{}),25000);timer.unref();await Promise.all(workers.map(({agent,client,service})=>client.run({handlers:service.handlers,signal:controller.signal,onError:e=>console.error(agent.name+'：'+(e.code||'CONNECTION_FAILED'))})));}
finally{controller.abort();clearInterval(timer);await heartbeatJob;await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),running:false});}
