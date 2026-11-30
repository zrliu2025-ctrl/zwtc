import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {localPrinterUri,normalizeAttributes,createPrinterAdapter,PrinterError} from '../extensions/printer/native.mjs';
import {createPrinterModel,sanitizePrinterFacts} from '../extensions/printer/model.mjs';
import {createPrinterService,loadPrinterConfig,writePrivateJson} from '../extensions/printer/agent.mjs';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
const report=(extra={})=>({Tests:[{StatusCode:'successful-ok',Successful:true,ResponseAttributes:[{'printer-state':3,'printer-make-and-model':'HP Test LaserJet','printer-name':'HP fixture','printer-is-accepting-jobs':true,'queued-job-count':0,...extra}]}]});
const local={schedulerRunning:true,queues:[],error:null};
async function config(t){const root=await mkdtemp(join(tmpdir(),'zhiwu-printer-'));t.after(()=>rm(root,{recursive:true,force:true}));return {uri:'',deviceFile:join(root,'device.json'),stateDirectory:root,discoverySeconds:2,monitorSeconds:60,model:null};}
const emptyAdapter={localStatus:async()=>local,discover:async()=>({candidates:[],method:'Bonjour / IPP',error:null}),query:async()=>{throw new Error('unexpected query');}};

test('打印机地址仅允许局域网 IPP，拒绝凭证、外网与注入式地址，配置强制只读',()=>{
 assert.equal(localPrinterUri('ipp://10.45.1.2/ipp/print'),'ipp://10.45.1.2/ipp/print');assert.match(localPrinterUri('ipps://hp.local:631/ipp/print'),/^ipps:/);
 for(const uri of ['http://10.1.2.3/','ipp://user:secret@10.1.2.3/','ipp://example.com/ipp/print','ipp://8.8.8.8/ipp/print','ipp://10.1.2.3/ipp/print?command=print','-x evil'])assert.throws(()=>localPrinterUri(uri));assert.throws(()=>loadPrinterConfig({PRINTER_READ_ONLY:'false'}));
});
test('耗材缺失、负值、真实零值与停止原因不伪造可用或百分比',()=>{
 const missing=normalizeAttributes(report());assert.equal(missing.status,'available');assert.equal(missing.suppliesReported,false);assert.deepEqual(missing.supplies,[]);
 const unknown=normalizeAttributes(report({'marker-names':['Black'],'marker-levels':[-1]}));assert.equal(unknown.supplies[0].percent,null);
 const empty=normalizeAttributes(report({'marker-names':['Black'],'marker-levels':[0]}));assert.equal(empty.supplies[0].percent,0);assert.equal(empty.status,'maintenance');assert.equal(normalizeAttributes(report({'printer-state':4})).status,'busy');assert.equal(normalizeAttributes(report({'printer-state-reasons':['media-jam-error']})).status,'maintenance');assert.throws(()=>normalizeAttributes({Tests:[{StatusCode:'client-error-not-authorized'}]}),{code:'PRINTER_AUTH_REQUIRED'});assert.throws(()=>normalizeAttributes({Tests:[{StatusCode:'successful-ok',ResponseAttributes:[]}]}));
});
test('未发现设备保持未知，与 Agent 在线区分；连续相同状态不会靠时间戳制造报警',async t=>{
 const c=await config(t),service=createPrinterService({config:c,adapter:emptyAdapter});const a=await service.report({discover:true}),b=await service.report({discover:true});assert.equal(a.device_status,'unknown');assert.equal(a.facts.device,null);assert.equal(a.model_used,false);assert.match(a.content,/没有提交打印任务/);assert.deepEqual(service.resourceSnapshot(a.facts),service.resourceSnapshot(b.facts));assert.equal((await stat(join(c.stateDirectory,'latest.json'))).mode&0o777,0o600);
});
test('已知地址不可达时直接定点检查并保留目标，不重复索要 IP，不伪造实时状态，地址可热更新',async t=>{
 const c=await config(t),uris=[];
 const service=createPrinterService({config:c,adapter:{...emptyAdapter,discover:async()=>{throw new Error('已知目标不应自动搜索');},query:async uri=>{uris.push(uri);throw new PrinterError('PRINTER_TIMEOUT','打印机查询超时');}}});
 await writePrivateJson(c.deviceFile,{uri:'ipp://10.152.73.198/ipp/print',source:'user-configuration-photo',verification:'pending'});
 const result=await service.report();assert.deepEqual(uris,['ipp://10.152.73.198/ipp/print']);assert.equal(result.device_status,'offline');assert.equal(result.facts.device,null);assert.equal(result.facts.targetConfigured,true);assert.equal(result.facts.targetUri,uris[0]);assert.match(result.content,/跨网段/);assert.doesNotMatch(result.content,/提供 IP 地址或型号/);assert.equal(service.resourceSnapshot(result.facts).attributes.device_connected,false);assert.equal(service.resourceSnapshot(result.facts).attributes.model,null);assert.equal(result.facts.printingPermitted,false);
 await writePrivateJson(c.deviceFile,{uri:'ipp://192.168.223.1/ipp/print',verification:'pending'});const retried=await service.report();assert.equal(retried.facts.targetUri,'ipp://192.168.223.1/ipp/print');assert.equal(uris.length,2);
});
test('发现多台惠普时不选第一台，只有唯一确认的惠普设备才自动绑定',async t=>{
 const c=await config(t),candidates=['ipp://10.0.0.2/ipp/print','ipp://10.0.0.3/ipp/print'].map(uri=>({uri})),adapter={...emptyAdapter,discover:async()=>({candidates,method:'Bonjour / IPP',error:null}),query:async uri=>({...normalizeAttributes(report()),uri})};
 const multi=await createPrinterService({config:c,adapter}).report({discover:true});assert.equal(multi.facts.error.code,'MULTIPLE_HP_PRINTERS');assert.equal(multi.facts.device,null);
 const single=await createPrinterService({config:c,adapter:{...adapter,discover:async()=>({candidates:candidates.slice(0,1),method:'Bonjour / IPP',error:null})}}).report({discover:true});assert.equal(single.facts.device.model,'HP Test LaserJet');assert.equal(JSON.parse(await readFile(c.deviceFile,'utf8')).uri,candidates[0].uri);assert.equal(single.device_status,'available');
});
test('模型使用 Responses 数组输入、store false 与结构化输出，省去设备地址和队列名称',async()=>{
 const facts={local:{...local,queues:[{name:'private-documents',uri:'ipp://10.1.2.3/ipp/print'}]},targetConfigured:true,device:{...normalizeAttributes(report()),uri:'ipp://10.1.2.3/ipp/print'},error:null};
 let called=false;const model=createPrinterModel({baseUrl:'http://127.0.0.1:12345/v1',model:'test-model',apiKey:'test-only-key',actorAuthorization:'test-actor',fetcher:async(url,init)=>{called=true;assert.equal(url,'http://127.0.0.1:12345/v1/responses');const payload=JSON.parse(init.body);assert.equal(payload.store,false);assert.equal(payload.stream,false);assert.ok(Array.isArray(payload.input));assert.equal(payload.text.format.type,'json_schema');assert.equal(payload.tools,undefined);assert.ok(!JSON.stringify(payload).includes('10.1.2.3'));assert.ok(!JSON.stringify(payload).includes('private-documents'));return Response.json({status:'completed',model:'test-model',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({summary:'可读取状态',findings:['设备空闲'],next_steps:[],needs_user_action:false})}]}]});}});
 assert.equal((await model.diagnose('查询状态',facts)).summary,'可读取状态');assert.ok(called);assert.equal(sanitizePrinterFacts(facts).device.name,undefined);
});
test('模型限流不反复打接口，诊断回退保留实测事实，不宣称打印机已连接',async t=>{
 let requests=0;const model=createPrinterModel({baseUrl:'http://127.0.0.1:12345/v1',model:'test',fetcher:async()=>{requests++;return Response.json({error:{message:'limited'}},{status:429});}}),c=await config(t);c.model=model;const service=createPrinterService({config:c,adapter:emptyAdapter});const a=await service.report({useModel:true}),b=await service.report({useModel:true});assert.equal(requests,1);assert.equal(a.model_error.code,'MODEL_HTTP_429');assert.equal(b.model_used,false);assert.equal(b.device_status,'unknown');assert.match(b.content,/原始|直接读取/);
});
const ippToolsAvailable=existsSync('/usr/bin/ipptool')&&(process.platform==='linux'?existsSync('/usr/bin/python3'):existsSync('/usr/bin/plutil'));
test('真实 CUPS 工具经本地协议测试服务器读取 IPP，仅发送 Get-Printer-Attributes',{skip:!ippToolsAvailable&&'需要本机 IPP 工具和 plist 解析器'},async t=>{
 let operations=[];
 const attr=(tag,name,value)=>{const n=Buffer.from(name),v=Buffer.isBuffer(value)?value:Buffer.from(String(value)),h=Buffer.alloc(3),length=Buffer.alloc(2);h[0]=tag;h.writeUInt16BE(n.length,1);length.writeUInt16BE(v.length);return Buffer.concat([h,n,length,v]);};
 const integer=value=>{const b=Buffer.alloc(4);b.writeInt32BE(value);return b;};
 const server=http.createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);const data=Buffer.concat(chunks);operations.push(data.readUInt16BE(2));const header=Buffer.from(data.subarray(0,8));header.writeUInt16BE(0,2);const body=Buffer.concat([header,Buffer.from([1]),attr(0x47,'attributes-charset','utf-8'),attr(0x48,'attributes-natural-language','en'),Buffer.from([4]),attr(0x23,'printer-state',integer(3)),attr(0x41,'printer-make-and-model','HP Protocol Fixture'),attr(0x42,'printer-name','Protocol Fixture'),attr(0x22,'printer-is-accepting-jobs',Buffer.from([1])),attr(0x21,'queued-job-count',integer(0)),attr(0x42,'marker-names','Black'),attr(0x21,'marker-levels',integer(45)),Buffer.from([3])]);res.writeHead(200,{'Content-Type':'application/ipp','Content-Length':body.length});res.end(body);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const result=await createPrinterAdapter().query(`ipp://127.0.0.1:${server.address().port}/ipp/print`);assert.equal(result.model,'HP Protocol Fixture');assert.equal(result.status,'available');assert.equal(result.supplies[0].percent,45);assert.deepEqual(operations,[0x000b]);
});
test('独立打印机 Agent 通过真实平台协议领取任务、回传进度与结果，无业务分支改动',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());let cookie='';async function api(path,body){const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value;}
 const owner=await api('/api/auth/register',{name:'打印机协议测试',email:'printer@example.test',password:'Printer-test-password-2026!'}),boot=await api('/api/bootstrap'),cid=boot.conversations[0].id,manifest=JSON.parse(await readFile(new URL('../examples/printer-agent.manifest.json',import.meta.url),'utf8')),a=await api('/api/agents',{workspace_id:owner.workspace_id,manifest,scope:'groups',groups:[cid]});assert.ok(manifest.capabilities.every(c=>c.effect==='read'));await api('/api/conversations/'+cid+'/members',{members:[a.agent_id]});
 const sent=await api('/api/conversations/'+cid+'/messages',{client_id:'printer-real-protocol',text:'请检查打印机为什么连不上，暂不出纸',calls:[{agent_id:a.agent_id,capability_id:'printer.assist',input:{text:'连接不上'}}]});
 const client=new AgentClient({platformUrl:app.url,agentToken:a.token}),job=await client.poll(),c=await config(t),service=createPrinterService({config:c,adapter:emptyAdapter});await client.execute(job,service.handlers);const task=await api('/api/tasks/'+sent.task_ids[0]);assert.equal(task.status,'completed');assert.equal(task.output.device_status,'unknown');assert.equal(task.output.facts.printingPermitted,false);assert.ok(task.events.some(e=>e.type==='progress'));assert.ok((await api('/api/bootstrap')).conversations[0].messages.some(m=>m.metadata.artifact_task_id===task.id));
});

test('旧群聊助手经 Windows 回传状态和碳粉，查询失败与网关在线分开处理',async t=>{
 const calls=[];let broken='',online=true;
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks));
  calls.push({method:req.method,url:req.url,body,auth:req.headers.authorization});
  const toner=body.instruction==='查询黑色碳粉余量';
  res.setHeader('content-type','application/json');
  if(broken===(toner?'toner':'status')){res.writeHead(503);res.end('{}');return;}
  res.end(JSON.stringify(toner?{action:'toner',supply:'black_toner',estimated_percent_remaining:0,message:'碳粉剩余 0%。'}
   :{action:'status',online,printer:'HP test',state:'idle',queued_jobs:0,message:online?'打印机在线，当前状态为空闲。':'打印机离线。'}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 const app=await startServer({port:0,references:false,databasePath:':memory:',
  servicePresets:JSON.stringify([{url,name:'Windows',category:'device',adapter:'windows-printer',path:'/v1/printer/status',queries:[{name:'碳粉',path:'/v1/printer/toner',keywords:['碳粉']}]}])});
 t.after(()=>app.close());
 let cookie='';
 async function api(path,data){
  const r=await fetch(app.url+path,{method:'POST',headers:{cookie,'content-type':'application/json','x-zhiwu-client':'web'},body:JSON.stringify(data)});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value;
 }
 const {workspace_id}=await api('/api/auth/register',{name:'printer-test',email:'group@example.test',password:'fixture-group-123'});
 const manifest=JSON.parse(await readFile(new URL('../examples/printer-agent.manifest.json',import.meta.url),'utf8'));
 const pull=await api('/api/agents',{workspace_id,manifest});
 const client=new AgentClient({platformUrl:app.url,agentToken:pull.token});
 await assert.rejects(client.request('/api/agent/printer/read',{reading:'status'}),{code:'PRINTER_BINDING'});
 await api('/api/service-agents/bind-printer',{agent_id:pull.agent_id,url,api_key:'fixture-only'});
 await assert.rejects(client.request('/api/agent/printer/read',{reading:'print'}),{code:'PRINTER_READING'});
 calls.length=0;
 const c={...await config(t),windows:loadPrinterConfig({PRINTER_WINDOWS_VIA_PLATFORM:'true'}).windows,uri:'ipp://10.0.0.1/ipp/print'};
 const noNative=new Proxy({},{get(){assert.fail('Windows 模式不应访问服务器本机 IPP');}});
 const service=createPrinterService({config:c,adapter:noNative,client});
 const ctx={signal:new AbortController().signal,progress:async()=>{}};
 const ask=text=>service.handlers['printer.assist']({text},ctx);
 assert.match((await ask('你能干嘛')).summary,/碳粉余量/);assert.equal(calls.length,0);
 const first=await ask('打印机什么状态');assert.equal(first.summary,'打印机在线，当前状态为空闲。');
 assert.deepEqual(calls.map(c=>c.body.instruction),['查询打印机状态']);
 assert.equal(service.resourceSnapshot(first.facts).attributes.queued_jobs,0);
 assert.equal((await ask('查碳粉')).summary,'碳粉剩余 0%。');
 broken='toner';assert.match((await ask('打印机什么状态')).summary,/空闲/);await assert.rejects(ask('查碳粉'),/Windows 打印服务查询失败/);
 broken='status';assert.equal((await ask('查碳粉')).summary,'碳粉剩余 0%。');await assert.rejects(ask('打印机什么状态'),/Windows 打印服务查询失败/);
 assert.equal(service.resourceSnapshot(await service.collect()).status,'unknown');
 broken='';online=false;const offline=service.resourceSnapshot(await service.collect());assert.equal(offline.status,'offline');assert.equal(offline.attributes.device_connected,false);
 assert.ok(calls.every(c=>c.method==='POST'&&c.url==='/v1/commands'&&c.auth==='Bearer fixture-only'&&Object.keys(c.body).length===1&&['查询打印机状态','查询黑色碳粉余量'].includes(c.body.instruction)));
 assert.ok(!(await readFile(join(c.stateDirectory,'latest.json'),'utf8')).includes('fixture-only'));
});
