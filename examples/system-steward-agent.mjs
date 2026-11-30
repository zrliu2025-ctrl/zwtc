import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {AgentClient} from '../sdk/agent.mjs';
import {loadStewardConfig,writePrivateJson} from '../extensions/steward/config.mjs';
import {createStewardModel} from '../extensions/steward/responses.mjs';
import {createStewardContext} from '../extensions/steward/context.mjs';
import {createStewardService} from '../extensions/steward/agent.mjs';

const config=await loadStewardConfig(),setup=JSON.parse(await readFile(config.setupFile,'utf8'));
const token=process.env.ZW_AGENT_TOKEN||String(await readFile(config.tokenFile,'utf8')).trim();
const client=new AgentClient({platformUrl:config.platformUrl,agentToken:token,sitesServiceToken:process.env.ZW_SITES_SERVICE_TOKEN});
const context=createStewardContext({databasePath:config.databasePath,workspaceId:setup.workspace_id,agentId:setup.agent_id,platformUrl:config.platformUrl});
const model=createStewardModel({...config.model,onStatus:status=>writePrivateJson(join(config.stateDirectory,'provider-status.json'),status)});
const service=createStewardService({context,model,client}),controller=new AbortController();let timer,heartbeatJob=null;
function heartbeat(){
 if(controller.signal.aborted)return Promise.resolve();
 if(heartbeatJob)return heartbeatJob;
 heartbeatJob=(async()=>{
  try{await client.request('/api/agent/heartbeat',{},controller.signal);await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),agentRunning:true,agentId:setup.agent_id,workspaceId:setup.workspace_id,model:config.model.model,readOnly:false,scope:'platform_usage_and_collaboration'});}
  catch(error){if(!controller.signal.aborted)console.error('系统管家心跳暂不可用：'+(error.code||'CONNECTION_FAILED'));}
 })().finally(()=>{heartbeatJob=null;});
 return heartbeatJob;
}
process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
console.log('系统管家已启动：平台问答、建群、邀请、任务分派与进度回传。模型：'+config.model.model);
try{await heartbeat();timer=setInterval(heartbeat,config.heartbeatSeconds*1000);timer.unref();await client.run({handlers:service.handlers,signal:controller.signal,onError:error=>console.error('系统管家连接暂不可用：'+(error.code||'CONNECTION_FAILED'))});}
finally{clearInterval(timer);controller.abort();await heartbeatJob;context.close();await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),agentRunning:false,readOnly:false});}
