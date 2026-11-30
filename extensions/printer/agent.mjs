import {readFile,writeFile,mkdir,rename,chmod} from 'node:fs/promises';
import {dirname} from 'node:path';
import {createPrinterAdapter,localPrinterUri} from './native.mjs';
import {collectWindowsFacts} from './windows.mjs';
import {createPrinterModel} from './model.mjs';

export function loadPrinterConfig(env=process.env){
 if(env.PRINTER_READ_ONLY&&env.PRINTER_READ_ONLY!=='true')throw new Error('本版打印机 Agent 仅支持只读诊断，不能关闭只读限制');
 const windows=env.PRINTER_WINDOWS_VIA_PLATFORM==='true';
 return {windows,uri:env.PRINTER_URI||'',deviceFile:env.PRINTER_DEVICE_FILE||'.data/printer-device.json',discoverySeconds:Math.max(2,Math.min(12,Number(env.PRINTER_DISCOVERY_SECONDS)||6)),monitorSeconds:Math.max(30,Number(env.PRINTER_MONITOR_SECONDS)||60),stateDirectory:env.PRINTER_STATE_DIR||'.data/printer-agent',model:env.MODEL_BASE_URL&&env.MODEL_NAME?createPrinterModel({baseUrl:env.MODEL_BASE_URL,model:env.MODEL_NAME,apiKey:env.MODEL_API_KEY,actorAuthorization:env.MODEL_ACTOR_AUTHORIZATION,timeoutMs:Number(env.MODEL_TIMEOUT_MS)||45000}):null};
}
export async function writePrivateJson(path,value){await mkdir(dirname(path),{recursive:true,mode:0o700});const temp=path+'.'+crypto.randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});await rename(temp,path);await chmod(path,0o600);}
export async function configuredUri(config){if(config.uri)return localPrinterUri(config.uri);try{return localPrinterUri(JSON.parse(await readFile(config.deviceFile,'utf8')).uri);}catch(e){if(e.code==='ENOENT')return '';throw e;}}
export function createPrinterService({config,adapter=createPrinterAdapter(),client}={}){
 if(config.windows&&!client)throw Error('Windows 查询需要打印助手的平台客户端');
 let collecting=null,last=null;
 async function collect({discover=false,signal}={}){
  if(collecting)return collecting;
  collecting=(async()=>{
   if(config.windows){
    const facts=await collectWindowsFacts(client,{discover,signal});
    await writePrivateJson(config.stateDirectory+'/latest.json',facts);last=facts;return facts;
   }
   const facts={at:new Date().toISOString(),readOnly:true,printingPermitted:false,targetConfigured:false,targetUri:null,local:await adapter.localStatus(signal),discovery:null,device:null,error:null};
   let uri='';try{uri=await configuredUri(config);}catch(e){facts.error={code:e.code||'DEVICE_CONFIG_INVALID',message:'打印机地址配置无法读取，请检查本地设备配置'};}
   facts.targetConfigured=!!uri;
   if(discover||!uri){try{facts.discovery=await adapter.discover(signal,config.discoverySeconds);}catch(e){if(signal?.aborted)throw e;facts.discovery={candidates:[],method:'Bonjour / IPP',error:e.code||'DISCOVERY_FAILED'};}}
   if(!uri&&facts.discovery?.candidates.length){
    const candidates=facts.discovery.candidates.slice(0,6),matches=[];
    for(let i=0;i<candidates.length;i+=2){const results=await Promise.allSettled(candidates.slice(i,i+2).map(c=>adapter.query(c.uri,signal)));for(let j=0;j<results.length;j++){const result=results[j];if(result.status==='fulfilled'&&/HP|Hewlett.?Packard/i.test(result.value.model||''))matches.push(result.value);}}
    if(matches.length===1){facts.device=matches[0];uri=matches[0].uri;facts.targetConfigured=true;facts.autoDetected=true;await writePrivateJson(config.deviceFile,{uri,model:matches[0].model,selectedAt:facts.at,source:'unique-hp-discovery'});}else if(matches.length>1)facts.error={code:'MULTIPLE_HP_PRINTERS',message:'发现多台惠普打印机，需要选择你办公室的那一台'};
   }
   facts.targetUri=uri||null;
   if(uri&&!facts.device){try{facts.device=await adapter.query(uri,signal);}catch(e){if(signal?.aborted)throw e;facts.error={code:e.code||'PRINTER_QUERY_FAILED',message:e.message};}}
   if(!uri&&!facts.error)facts.error={code:'PRINTER_ADDRESS_REQUIRED',message:'尚未发现可确认的惠普打印机，需要面板上的 IP 地址或型号'};
   last=facts;await writePrivateJson(config.stateDirectory+'/latest.json',facts);return facts;
  })().finally(()=>{collecting=null;});return collecting;
 }
 async function report({text='',discover=false,useModel=false,signal}={}){
  if(config.windows&&/你能干[嘛吗]|你(?:都)?能(?:做|干)什么|有哪些功能|支持哪些操作/.test(text)){
   const summary='我可以通过 Windows 查询惠普打印机的在线状态、排队任务和黑色碳粉余量。可以问“打印机什么状态？”或“碳粉还剩多少？”';
   return {content:summary,summary,device_status:'unknown',model_used:false,model:null,facts:{readOnly:true,printingPermitted:false},model_error:null};
  }
  const askToner=/碳粉|墨粉|墨量|硒鼓|耗材|余量|toner/i.test(text);
  const diagnostic=/诊断|分析|为什么|原因|故障|解释/.test(text);
  // A simple chat query must not wait for an unrelated device operation.
  const singleRead=config.windows&&text&&!discover&&!diagnostic;
  const facts=singleRead?await collectWindowsFacts(client,{signal,reading:askToner?'toner':'status'}):await collect({discover,signal});
  let diagnosis=null,modelError=null;
  if(facts.windows){
   const failure=askToner?facts.windows.tonerError:facts.error;
   if(failure)throw Error(failure.message);
   const summary=askToner?facts.windows.toner:facts.windows.status;
   const details=[summary];
   if(!askToner&&facts.device?.queuedJobs!=null)details.push('排队任务：'+facts.device.queuedJobs+' 个。');
   if(!askToner&&facts.windows.toner)details.push(facts.windows.toner);
   if(discover&&facts.device?.model)details.push('Windows 已绑定的设备：'+facts.device.model);
   if(useModel&&config.model&&diagnostic){
    try{diagnosis=await config.model.diagnose(text,facts,signal);details.push(diagnosis.summary,...(diagnosis.next_steps||[]));}
    catch(e){if(signal?.aborted)throw e;modelError={code:e.code||'MODEL_FAILED',message:'模型解读暂不可用'};}
   }
   return {content:details.join('\n'),summary,device_status:facts.device?.status||'unknown',model_used:!!diagnosis,model:diagnosis?.model||null,facts,model_error:modelError};
  }
  if(useModel&&config.model){try{diagnosis=await config.model.diagnose(text,facts,signal);}catch(e){if(signal?.aborted)throw e;modelError={code:e.code||'MODEL_FAILED',message:e.message};}}
  const deviceStatus=facts.device?.status||(facts.targetConfigured?'offline':'unknown'),summary=facts.error?.message||(facts.device?'打印机状态已读取':'尚未取得设备状态');
  const lines=[summary,'','**实测结果**',`- 系统打印服务：${facts.local.schedulerRunning?'运行中':'未确认可用'}`,`- 本机已添加打印队列：${facts.local.queues.length} 个`];
  if(facts.targetUri)lines.push('- 本次查询目标：'+facts.targetUri);
  if(facts.discovery)lines.push(`- Bonjour/IPP 发现：${facts.discovery.candidates.length} 个地址${facts.discovery.error?'（发现过程未完成）':''}`);
  if(facts.device){const d=facts.device;lines.push(`- 打印机型号：${d.model}`,`- 设备状态：${({idle:'空闲',processing:'正在处理',stopped:'已停止',unknown:'未知'})[d.state]}`,`- 是否接受打印任务：${d.acceptingJobs===null?'未提供':d.acceptingJobs?'是':'否'}`,`- 设备队列任务：${d.queuedJobs??'未提供'}`);if(d.reasons.length)lines.push('- 设备状态说明：'+d.reasons.join('、'));if(d.supplies.length)for(const s of d.supplies)lines.push(`- ${s.name}：${s.percent===null?'设备未提供墨量/碳粉百分比':s.percent+'%'}`);else lines.push('- 耗材余量：设备未提供，不能判断是否缺墨/碳粉');}
  if(facts.error)lines.push('- 诊断：'+facts.error.message+`（${facts.error.code}）`);
  if(diagnosis)lines.push('','**模型解读**',diagnosis.summary,...diagnosis.findings.map(s=>'- '+s));
  if(diagnosis?.next_steps.length)lines.push('','**建议下一步**',...diagnosis.next_steps.map(s=>'- '+s));
  else if(!facts.device&&facts.targetConfigured){
   const next=({PRINTER_AUTH_REQUIRED:'目标设备要求身份验证，请由设备管理员提供授权访问方式。',IPP_PATH_NOT_FOUND:'目标地址有响应，但 IPP 路径不存在；请核对这台设备的 IPP 服务路径。',PRINTER_TLS_ERROR:'目标设备的证书未通过验证，请核对设备证书与访问地址；本次没有绕过验证。'})[facts.error?.code]||'已记录目标地址。请确认打印机开机且地址仍有效，并核对电脑与打印机的网络是否互通；不同子网需要允许跨网段访问。';
   lines.push('','**连接排查**','- '+next,'- 本轮尚未读取到设备实时状态，不能判断纸张、耗材或当前任务；后台会继续只读重试。');
  }else if(!facts.device)lines.push('','**需要补充的信息**','- 查看打印机面板的网络/Wi-Fi 信息，提供 IP 地址或型号；也可以从一台能打印的电脑查看打印机地址。');
  if(modelError)lines.push('',`模型解读暂不可用（${modelError.code}），以上为直接读取的诊断结果。`);
  lines.push('','本次仅查询状态，没有提交打印任务或修改打印机设置。');
  return {content:lines.join('\n'),summary:summary.slice(0,300),device_status:deviceStatus,model_used:!!diagnosis,model:diagnosis?.model||null,facts,model_error:modelError};
 }
 const handlers={
  'printer.assist':async(input,ctx)=>{await ctx.progress({percent:10,message:config.windows?'正在通过 Windows 查询打印机':'正在读取本机打印服务与局域网设备状态'});const result=await report({text:input.text,discover:/发现|查找|搜索|找不到|连不上|连接不上/.test(input.text),useModel:true,signal:ctx.signal});await ctx.progress({percent:95,message:result.facts.device?'已读取真实设备状态':'诊断完成，尚未定位到可连接的打印机'});return result;},
  'printer.status':async(input,ctx)=>{await ctx.progress({percent:10,message:'正在读取打印机、耗材和本地队列状态'});return report({signal:ctx.signal});},
  'printer.discover':async(input,ctx)=>{await ctx.progress({percent:10,message:config.windows?'正在查询 Windows 已绑定的设备':'正在发现局域网内广播的打印机，不扫描整个网段'});return report({discover:true,signal:ctx.signal});}
 };
 function resourceSnapshot(facts){return {status:facts.device?.status||(facts.targetConfigured&&!facts.windows?'offline':'unknown'),attributes:{read_only:true,printing_permitted:false,device_connected:!!facts.device&&facts.device.reachable!==false,model:facts.device?.model||null,state:facts.device?.state||'unknown',accepting_jobs:facts.device?.acceptingJobs??null,queued_jobs:facts.device?.queuedJobs??null,supplies:facts.device?.supplies||[],supplies_reported:facts.device?.suppliesReported||false,diagnostic_code:facts.error?.code||null,local_queue_count:facts.local?.queues.length??null}};}
 return {collect,report,handlers,resourceSnapshot,get last(){return last;}};
}
