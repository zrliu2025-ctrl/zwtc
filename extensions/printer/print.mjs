import {isPrintStatusQuestion} from '../../web/printer-chat.js';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createGateway} from '../agent-studio/gateway.mjs';
import {studioEnvironment} from '../agent-studio/environment.mjs';
import {invokeFunction,readServiceJson} from '../managed-llm/provider.mjs';

export const printCapability={id:'printer.print',name:'按要求排版并打印',effect:'external_write',
 input_schema:{type:'object',properties:{text:{type:'string',minLength:1,maxLength:16000}},required:['text'],additionalProperties:false},
 output_schema:{type:'object',properties:{message:{type:'string'},content:{type:'string'}},required:['message','content'],additionalProperties:false}};
const planSchema={type:'object',additionalProperties:false,required:['action','title','author','body','style','orientation','copies','file_id','one_page','reply'],properties:{
 action:{enum:['document','attachment','job_status','reply']},title:{type:'string',maxLength:150},author:{type:'string',maxLength:100},body:{type:'string',maxLength:12000},
 style:{enum:['poem','text']},orientation:{enum:['portrait','landscape','auto']},copies:{type:'integer',minimum:1,maximum:5},
 file_id:{type:'string',maxLength:120},one_page:{type:'boolean'},reply:{type:'string',maxLength:1000}}};
const instructions='你是中文打印助手。理解用户是否要求现在出纸，以及要打印的具体内容、横纵方向和份数。用户明确要求打印才选 document 或 attachment。询问刚才的作业是否完成、查询打印结果或给出作业号时选 job_status。询问、否定、假设、仅预览、取消、没说明要打印什么、目标不清和无法支持的要求用 reply，给予有用的回答或提问。打印一首未指定的诗时可原创；指定作品则使用你确知的准确原文和作者，不确定时请用户提供正文。用户给出的正文忠实保留，文稿不包含操作说明；按诗行分行。不虚构附件，只选本次列出的 PDF。用户要打印附件但未上传时询问。横着打即 landscape；默认纸张 A4，文稿默认 portrait，附件默认 auto。默认 1 份，超过 5 份或无法满足的装订、纸型或选页等要求用 reply，不擅自改规格。one_page 标记明确要求单页。reply 不声称已打印。仅返回结构化计划。';
export function createPrintPlanner(env=process.env){
 const settings=studioEnvironment({...env,LLM_CONFIG_FILE:env.PRINTER_MODEL_CONFIG_FILE||env.LLM_CONFIG_FILE});
 const gateway=createGateway({...settings,LLM_MODEL:env.PRINTER_MODEL||settings.LLM_MODEL||settings.MODEL_NAME,LLM_MOCK_MODE:'false'},invokeFunction);
 return (text,files,signal)=>gateway.call('plan_print',planSchema,instructions,{text,attachments:files.map(({id,name,mime})=>({id,name,mime}))},signal);
}
function pdfProcess(args,input,signal){
 const tool=fileURLToPath(new URL('./print_pdf.py',import.meta.url));
 return new Promise((resolve,reject)=>{
  const child=spawn(process.env.PAPER_PYTHON||'python3',['-I',tool,...args],{stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,...(process.env.PAPER_FONT?{PAPER_FONT:process.env.PAPER_FONT}:{})},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
  const chunks=[],errors=[];child.on('error',reject);child.stdin.on('error',()=>{});
  child.stdout.on('data',chunk=>chunks.push(chunk));child.stderr.on('data',chunk=>errors.push(chunk));
  child.on('close',code=>code===0?resolve(Buffer.concat(chunks)):reject(Error('PDF 排版失败：'+Buffer.concat(errors).toString().trim().slice(-200))));
  child.stdin.end(input);
 });
}
export function renderPrintPdf(plan,signal){return pdfProcess([],JSON.stringify(plan),signal);}
function jobNote(data){
 if(/timed?\s*out|timeout/i.test(String(data.error||'')))return 'Windows 等候打印机确认时超时。';
 return '';
}
export async function printDocument({job,planner,loadPdf,previousJob,connection,check,checkpoint,progress,signal,pollMs=1000,waitMs=120000}){
 const finish=message=>({message,content:message});
 const saved=job.checkpoint||{};
 if(saved.submitting&&!saved.remoteId)return {uncertain:'此前提交的回执丢失，请先核对 Windows 打印队列，避免重复出纸。'};
 const cfg=await connection();
 if(saved.base&&saved.base!==cfg.base_url)throw Error('打印服务地址已变更，请先核对原队列。');
 const plan=saved.plan||(isPrintStatusQuestion(job.input.text)?{action:'job_status'}:await planner(job.input.text,job.files,signal));
 if(plan.action==='job_status'){
  const prior=await previousJob(job.input.text.match(/\b[0-9a-f]{32}\b/i)?.[0]?.toLowerCase());
  if(!prior||prior.base!==cfg.base_url)return finish('这个对话里没有找到你在这台设备上的打印作业。');
  const {data}=await readServiceJson(cfg,'/v1/jobs/'+prior.remoteId,signal);
  if(data?.id!==prior.remoteId)throw Error('Windows 作业回执不匹配。');
  const status={queued:'已排队',printing:'正在打印',completed:'已完成',failed:'失败',unknown:'尚未确认出纸'}[data.status]||'状态未知';
  return finish('Windows 作业 '+prior.remoteId+'：'+status+'。'+jobNote(data)+(prior.confirmedByRequester?'发起人已现场确认出纸。':''));
 }
 if(plan.action==='reply')return finish(plan.reply||'请说明要打印的内容。');
 if(!['attachment','document'].includes(plan.action)||!Number.isInteger(plan.copies)||plan.copies<1||plan.copies>5||!['auto','portrait','landscape'].includes(plan.orientation))throw Error('打印要求解析不完整，请补充内容、方向和份数。');
 // Check unambiguous physical limits in the request independently of generation.
 if(!saved.plan){
  const text=job.input.text;
  if(/(?:只打|仅打|打印|只要|只需)?一页一份|只(?:打印|打|要)一页|只(?:打印|打|要)一张/.test(text))plan.one_page=true;
  const counts=[...text.matchAll(/([一二两三四五六七八九十百零〇\d]+)\s*份/g)].map(m=>m[1]);
  if(counts.length===1){
   const value=counts[0],copies=/^\d+$/.test(value)?Number(value):({一:1,二:2,两:2,三:3,四:4,五:5})[value];
   if(!copies||copies>5||plan.copies!==copies)throw Error('打印份数须与指令一致，且在一至五份之间。请核对后再提交。');
  }
  if(/横着打|横向打印/.test(text)&&!/纵向|竖着/.test(text)&&plan.orientation!=='landscape')throw Error('识别的纸张方向与横向要求不符，已停止提交。');
 }
 const label=(plan.title||'PDF 附件').slice(0,150),layout={auto:'自动方向',portrait:'纵向',landscape:'横向'}[plan.orientation];
 let remoteId=saved.remoteId;
 if(!remoteId){
  await progress('已理解要求，正在准备'+layout+' PDF');
  let pdf;
  if(plan.action==='attachment'){
   const selected=job.files.find(f=>f.id===plan.file_id&&f.mime==='application/pdf');
   if(!selected)return finish('请在本条消息中附上要打印的 PDF。');
   pdf=Buffer.from(await loadPdf(selected));
  }else{
   if(!plan.body?.trim())throw Error('文稿正文为空，请提供原文或内容要求。');
   pdf=await renderPrintPdf(plan,signal);
  }
  if(!pdf.subarray(0,5).equals(Buffer.from('%PDF-'))||pdf.length>20*1024*1024)throw Error('需要一个不超过 20 MiB 的 PDF 文件。');
  if(plan.action==='attachment')await pdfProcess(['inspect',plan.one_page?'1':'25'],pdf,signal);
  await check();
  const live=await connection();
  if(live.base_url!==cfg.base_url)throw Error('打印设备配置已变更，请重新核对目标。');
  await checkpoint({plan,base:cfg.base_url,submitting:true});
  await check();
  try{
   const {data}=await readServiceJson(live,'/v1/jobs/base64',signal,{idempotency_key:job.operation_id,pdf_base64:pdf.toString('base64'),orientation:plan.orientation,copies:plan.copies});
   if(!/^[a-f0-9]{32}$/.test(data?.id))return {uncertain:'Windows 接收结果不明，请先核对打印队列。'};
   remoteId=data.id;
  }catch(e){
   if(e.status>=400&&e.status<500&&![408,409,429].includes(e.status))throw Error('Windows 拒绝打印文件（HTTP '+e.status+'）。');
   return {uncertain:'未收到可靠的提交回执，请先核对 Windows 队列。任务编号 '+job.operation_id};
  }
  try{
   await checkpoint({plan,base:cfg.base_url,submitting:true,remoteId});
   await progress('Windows 已接收打印作业 '+remoteId+'，正在核对结果');
  }catch(e){
   if(signal?.aborted)throw e;
   return {uncertain:'Windows 已接收作业 '+remoteId+'，平台未能保存完整回执。'};
  }
 }
 const deadline=Date.now()+waitMs;
 do{
  try{
   const {data}=await readServiceJson(cfg,'/v1/jobs/'+remoteId,signal);
   if(data?.id===remoteId){
    if(data.status==='completed')return finish('Windows 已报告《'+label+'》打印完成，'+layout+'，'+plan.copies+' 份。作业编号 '+remoteId+'。');
    if(data.status==='failed')throw Object.assign(Error('Windows 报告打印失败。作业编号 '+remoteId+'。'),{terminal:true});
    if(data.status==='unknown')return {uncertain:'Windows 已接收《'+label+'》（'+layout+'，'+plan.copies+' 份），尚未确认出纸。'+jobNote(data)+'作业编号 '+remoteId+'。'};
   }
  }catch(e){if(e.terminal||signal?.aborted)throw e;}
  await sleep(pollMs,undefined,{signal});
 }while(Date.now()<deadline);
 return {uncertain:'Windows 已接收作业 '+remoteId+'，最终打印结果暂未确认。'};
}
