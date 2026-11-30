import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {AgentClient} from '../sdk/agent.mjs';
import {loadPrinterConfig,createPrinterService,writePrivateJson} from '../extensions/printer/agent.mjs';

const config=loadPrinterConfig(),secret=process.env.ZW_AGENT_TOKEN||String(await readFile(process.env.ZW_AGENT_TOKEN_FILE||'.data/printer-agent.token','utf8')).trim();
const client=new AgentClient({platformUrl:process.env.ZW_PLATFORM_URL||'http://127.0.0.1:4317',agentToken:secret,sitesServiceToken:process.env.ZW_SITES_SERVICE_TOKEN}),service=createPrinterService({config}),controller=new AbortController();
let monitoring=false,interval;
async function monitor(){
 if(monitoring||controller.signal.aborted)return;monitoring=true;
 try{const facts=await service.collect({signal:controller.signal}),snapshot=service.resourceSnapshot(facts);await client.request('/api/agent/heartbeat',{},controller.signal);const resources=await client.resources(controller.signal);for(const resource of resources)await client.reportResource(resource.id,snapshot,controller.signal);await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),agentRunning:true,deviceStatus:snapshot.status,deviceConnected:!!facts.device,readOnly:true,printingPermitted:false,diagnosticCode:facts.error?.code||null,modelConfigured:!!config.model});console.log('打印机监测：'+snapshot.status+(facts.error?' · '+facts.error.code:''));}
 catch(e){if(!controller.signal.aborted)console.error('打印机监测未完成：'+(e.code||'MONITOR_FAILED'));}finally{monitoring=false;}
}
process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
console.log('惠普打印机 Agent 已启动：仅查询状态，不发送打印任务。');
await mkdir(config.stateDirectory,{recursive:true,mode:0o700});
await monitor();interval=setInterval(()=>monitor(),config.monitorSeconds*1000);interval.unref();
try{await client.run({handlers:service.handlers,signal:controller.signal,onError:e=>console.error('Agent 连接暂不可用：'+(e.code||'CONNECTION_FAILED'))});}
finally{clearInterval(interval);controller.abort();await writePrivateJson(join(config.stateDirectory,'runtime.json'),{at:new Date().toISOString(),agentRunning:false,readOnly:true,printingPermitted:false});}
