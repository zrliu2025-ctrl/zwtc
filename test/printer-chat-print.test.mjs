import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {startServer} from '../server/node.mjs';
import {printerChatCapability} from '../web/printer-chat.js';
import {printCapability,printDocument,renderPrintPdf} from '../extensions/printer/print.mjs';

test('真实聊天任务生成一页横向中文 PDF，接收 Windows 终态并去重。否定请求不出纸',async t=>{
 const requests=[],jobId='a'.repeat(32);let lookups=0,unknown=false;
 const win=http.createServer(async(req,res)=>{
  const bytes=[];for await(const b of req)bytes.push(b);const data=bytes.length?JSON.parse(Buffer.concat(bytes)):null;
  res.setHeader('content-type','application/json');
  if(req.url==='/v1/commands'){const status=data.instruction==='查询打印机状态';return res.end(JSON.stringify({action:status?'status':'toner',message:'ok'}));}
  if(req.url==='/v1/jobs/base64'){assert.equal(req.headers.authorization,'Bearer print-fixture');requests.push(data);res.writeHead(202);return res.end(JSON.stringify({id:jobId,status:'queued'}));}
  if(req.url==='/v1/jobs/'+jobId){return res.end(JSON.stringify({id:jobId,status:unknown?'unknown':++lookups%2?'printing':'completed'}));}
  res.writeHead(404);res.end('{}');
 });
 await new Promise(r=>win.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>win.close(r)));
 const url='http://127.0.0.1:'+win.address().port;
 const preset={name:'Windows',category:'device',adapter:'windows-printer',url,printing:true,path:'/v1/printer/status',queries:[{name:'耗材',path:'/v1/printer/toner',keywords:['碳粉']}]};
 const planner=async text=>text.includes('打印结果')?{action:'job_status'}:text.includes('不要')?{action:'reply',reply:'已按要求保留文稿。'}:{action:'document',title:'春日小诗',author:'',body:'春风吹绿江边柳，\n细雨轻敲窗前花。',style:'poem',orientation:'landscape',copies:1,one_page:true};
 const app=await startServer({host:'127.0.0.1',port:0,databasePath:':memory:',references:false,servicePresets:JSON.stringify([preset]),printerPlanner:planner});t.after(()=>app.close());
 let cookie='';
 async function api(path,data){
  const r=await fetch(app.url+path,{method:data?'POST':'GET',headers:{cookie,'content-type':'application/json','x-zhiwu-client':'web'},body:data&&JSON.stringify(data)});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value;
 }
 const {workspace_id}=await api('/api/auth/register',{email:'print@example.test',password:'fixture-only-12345',name:'联调'});
 const source=await api('/api/service-agents/connect',{workspace_id,url,name:'惠普打印机查询',path:preset.path,api_key:'print-fixture'});
 const pull=await api('/api/agents',{workspace_id,manifest:JSON.parse(await readFile(new URL('../examples/printer-agent.manifest.json',import.meta.url),'utf8'))});
 await api('/api/service-agents/bind-printer',{agent_id:pull.agent_id,url,api_key:'print-fixture'});
 await api('/api/service-agents/enable-print',{agent_id:pull.agent_id});
 const cid=(await api('/api/conversations',{workspace_id,kind:'group',name:'打印',members:[source.agent_id,pull.agent_id]})).id;
 async function ask(id,text,key,expected='completed'){
  const response=await api('/api/conversations/'+cid+'/messages',{text,client_id:key,calls:[{agent_id:id,capability_id:'printer.print',input:{text}}]});
  let task;
  for(let i=0;i<180;i++){task=await api('/api/tasks/'+response.task_ids[0]);if(!['running','queued'].includes(task.status))break;await sleep(100);}
  assert.equal(task.status,expected,JSON.stringify(task.error));return task;
 }
 const caps={capabilities:[{id:'service.read'},printCapability]};
 assert.equal(printerChatCapability(caps,'看看碳粉余量').id,'service.read');
 assert.equal(printerChatCapability(caps,'帮我打印一首诗，七律长征，横着打').id,'printer.print');
 for(const {agent_id} of [source,pull]){
  const text='帮我打印一首春日的小诗，横着打',key='sample-'+agent_id;
  const job=await ask(agent_id,text,key);assert.equal(job.effect,'external_write');assert.match(job.output.message,/横向，1 份/);
  assert.equal((await ask(agent_id,text,key)).id,job.id);
 }
 assert.equal(requests.length,2);
 assert.equal(new Set(requests.map(v=>v.idempotency_key)).size,2);
 for(const req of requests){assert.equal(req.orientation,'landscape');assert.equal(req.copies,1);assert.match(Buffer.from(req.pdf_base64,'base64').subarray(0,8).toString(),/^%PDF-/);}
 await ask(source.agent_id,'不要打印，我只是询问','negative');assert.equal(requests.length,2);
 assert.match((await ask(source.agent_id,'查一下上次打印结果','read-job')).output.message,new RegExp(jobId));
 assert.equal(requests.length,2);
 unknown=true;
 const waiting=await ask(source.agent_id,'打印一份春日小诗','physical','waiting_external');
 assert.match(waiting.waiting.reason,/尚未确认出纸/);
 const ack={task_id:waiting.id,revision:waiting.revision};
 assert.equal((await api('/api/service-agents/confirm-print',ack)).status,'completed');
 assert.equal((await api('/api/service-agents/confirm-print',ack)).deduplicated,true);
 assert.equal((await api('/api/tasks/'+waiting.id)).output.confirmation,'requester');
 assert.match((await ask(source.agent_id,'查一下上次打印结果','check-confirmed')).output.message,/发起人已现场确认出纸/);
 assert.equal(requests.length,3);
 const result=await printDocument({job:{checkpoint:{submitting:true},files:[]}});assert.ok(result.uncertain);
});

test('PDF 附件按任务选择、检查实页数，单份授权和已提交的作业不能触发额外提交',async t=>{
 let posted=0;
 const id='d'.repeat(32);
 const server=http.createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='POST'){
   let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);
   assert.equal(body.orientation,'landscape');assert.equal(body.copies,1);assert.equal(body.idempotency_key,'test-operation');
   posted++;
  }
  res.end(JSON.stringify({id,status:req.method==='POST'?'queued':'completed'}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 let plan={action:'attachment',file_id:'attached',title:'测试附件',copies:1,orientation:'landscape',one_page:true};
 const pages=await renderPrintPdf({action:'document',title:'样张',author:'',style:'text',body:Array(90).fill('多页测试文本').join('\n'),orientation:'portrait',one_page:false});
 const single=await renderPrintPdf({title:'样张',author:'',style:'poem',body:'打印附件。',orientation:'landscape',one_page:true});
 let bytes=pages,checkpoint;
 const job={input:{text:'横着打一份，只打一页'},files:[{id:'attached',mime:'application/pdf'}],operation_id:'test-operation'};
 const run=()=>printDocument({job,planner:async()=>plan,loadPdf:async f=>{assert.equal(f.id,'attached');return bytes;},connection:async()=>({base_url:base,deployment:'intranet'}),check:async()=>{},progress:async()=>{},checkpoint:async v=>{checkpoint=v;},pollMs:2});
 await assert.rejects(run(),/页数/);assert.equal(posted,0);
 bytes=single;plan={...plan,copies:2};await assert.rejects(run(),/份数/);assert.equal(posted,0);
 plan={...plan,copies:1,file_id:'unrelated'};assert.match((await run()).message,/附上/);assert.equal(posted,0);
 plan={...plan,file_id:'attached'};assert.match((await run()).message,/打印完成/);assert.equal(posted,1);
 job.checkpoint=checkpoint;assert.match((await run()).message,/打印完成/);assert.equal(posted,1);
});
