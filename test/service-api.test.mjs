import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startServer} from '../server/node.mjs';
import {discoverOperations,renderResult,serviceCatalog,readPath} from '../extensions/service-api/connector.mjs';
import {serviceAddress} from '../web/service-api.js';
import {sealCredentials} from '../web/agent-llm-form.js';

test('服务发现保留可用 GET 操作，过滤写操作与无法提供的参数',()=>{
 const doc={paths:{'/status':{get:{summary:'打印机状态'}},'/jobs':{post:{}},'/query':{get:{parameters:[{name:'q',in:'query',required:true}]}},'/devices':{get:{parameters:[{name:'id',in:'query',required:true}]}},'/print':{get:{}},'/api/print/status':{get:{}}}};
 assert.deepEqual(discoverOperations(doc).map(o=>[o.path,o.query_param]),[['/status',''],['/query','q'],['/api/print/status','']]);
 assert.deepEqual(discoverOperations({routes:['GET /status','POST /print']}).map(o=>o.path),['/status']);
 assert.throws(()=>readPath('//other.host/status'));assert.throws(()=>readPath('/../status'));assert.throws(()=>readPath('/reset'));
 const catalog=serviceCatalog('[{"name":"设备","url":"http://127.0.0.1:8765/api"}]');
 assert.equal(catalog.resolve('http://127.0.0.1:8765/api').deployment,'intranet');
 assert.throws(()=>catalog.resolve('http://127.0.0.1:8765/other'));assert.throws(()=>catalog.resolve('https://127.0.0.1'));
 assert.doesNotMatch(renderResult({nested:[{token:'hidden',log:'private-bearer-value'}]},'private-bearer-value'),/hidden|private-bearer-value/);
});
test('加密令牌接入、真实 GET 查询、群聊回传、权限和令牌轮换',async t=>{
 const observed=[];let token='service-fixture-secret-01',doc=true,reject=false;
 const backend=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');observed.push([req.method,u.pathname,u.searchParams.get('q')]);
  res.setHeader('Content-Type','application/json');
  if(req.headers.authorization!=='Bearer '+token){res.statusCode=401;res.end('{"error":"unauthorized"}');return;}
  if(doc&&u.pathname==='/openapi.json'){res.end(JSON.stringify({paths:{'/lookup':{get:{summary:'读数',parameters:[{in:'query',name:'q',required:true}]}},'/print':{post:{}}}}));return;}
  if(!doc&&u.pathname==='/'){res.end('{"endpoints":["GET /lookup","POST /print"]}');return;}
  if(u.pathname==='/lookup'){res.end(JSON.stringify(reject?{error:'busy'}:{state:'ready',toner:76,query:u.searchParams.get('q'),token}));return;}
  if(u.pathname==='/state'){res.end(JSON.stringify({printer:'测试机',online:true,state:'idle',queued_jobs:0,accepting_jobs:true}));return;}
  if(u.pathname==='/toner'){res.end(JSON.stringify({supply:'black_toner',estimated_percent_remaining:0}));return;}
  res.statusCode=404;res.end('{}');
 });
 await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(r=>backend.close(r)));
 const url='http://127.0.0.1:'+backend.address().port;
 const app=await startServer({port:0,databasePath:':memory:',references:false,servicePresets:JSON.stringify([{name:'测试打印助手',category:'device',url,path:'/state',queries:[{name:'耗材',path:'/toner',keywords:['碳粉','耗材']}]}])});t.after(()=>app.close());
 async function account(name){
  const r=await fetch(app.url+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json','x-zhiwu-client':'web'},body:JSON.stringify({email:name+'@example.test',name,password:'Service-api-fixture-2026!'})});
  assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];
 }
 const owner=await account('owner'),other=await account('member');
 async function request(path,body,cookie=owner){
  const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{cookie,'x-zhiwu-client':'web','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {code:r.status,data:await r.json()};
 }
 async function api(...args){const {code,data}=await request(...args);assert.ok(code<300,JSON.stringify(data));return data;}
 const boot=await api('/api/bootstrap'),wid=boot.workspace.id,cid=boot.conversations[0].id,base='/api/service-agents/';
 const config={workspace_id:wid,url,name:'测试打印助手',path:'/lookup',query_param:'q',sample:'耗材'};
 assert.equal((await api(base+'presets?workspace_id='+wid)).presets[0].url,url);
 const auth=await request(base+'discover',config);assert.equal(auth.data.error.code,'SERVICE_AUTH');assert.equal(auth.data.error.details.upstream_status,401);
 assert.equal((await request(base+'connect',config)).code,502);
 const sealed=await sealCredentials({...config,api_key:token},async path=>api(path));assert.ok(!JSON.stringify(sealed).includes(token));
 assert.deepEqual((await api(base+'discover',sealed)).operations,[{path:'/lookup',query_param:'q',label:'读数'}]);
 doc=false;assert.equal((await api(base+'discover',sealed)).operations[0].path,'/lookup');
 assert.doesNotMatch((await api(base+'verify',sealed)).preview,new RegExp(token));
 reject=true;assert.equal((await request(base+'connect',sealed)).data.error.code,'SERVICE_RESPONSE');reject=false;
 const {agent_id}=await api(base+'connect',sealed);
 const saved=await api(base+agent_id);assert.equal(saved.has_token,true);assert.ok(!JSON.stringify(saved).includes(token));
 const row=app.db.sqlite.prepare('SELECT token_enc FROM agent_service_connections WHERE agent_id=?').get(agent_id);assert.ok(row.token_enc&&!row.token_enc.includes(token));
 assert.equal((await request(base+agent_id,undefined,other)).code,404);
 assert.equal((await request(base+'verify',{...config,agent_id},other)).code,404);
 await api('/api/conversations/'+cid+'/members',{members:[agent_id]});
 const call=await api('/api/conversations/'+cid+'/messages',{text:'@测试打印助手 查碳粉',client_id:crypto.randomUUID(),calls:[{agent_id,input:{text:'查碳粉'}}]});
 const end=Date.now()+5000;let task;
 do{task=await api('/api/tasks/'+call.task_ids[0]);if(task.status==='completed')break;await new Promise(r=>setTimeout(r,30));}while(Date.now()<end);
 assert.equal(task.status,'completed');assert.match(task.output.message,/76/);assert.ok(observed.some(r=>r[1]==='/lookup'&&r[2]==='查碳粉'));
 assert.ok((await api('/api/bootstrap')).conversations[0].messages.some(m=>m.sender_id===agent_id&&m.text.includes('ready')));
 token='service-fixture-secret-02';assert.equal((await request(base+'verify',{...config,agent_id})).data.error.code,'SERVICE_AUTH');
 await api(base+'connect',{...config,agent_id,verified_at:saved.verified_at,api_key:token});
 assert.equal((await request(base+'connect',{...config,agent_id,verified_at:saved.verified_at})).code,409);
 const dual={...config,path:'/state',name:'设备双查询',query_param:'',api_key:token};
 assert.deepEqual((await api(base+'verify',dual)).queries,['耗材']);
 const device=(await api(base+'connect',dual)).agent_id;
 await api('/api/conversations/'+cid+'/members',{members:[device]});
 for(const [question,expected] of [['当前状态','当前状态为空闲'],['查询耗材','黑色碳粉估计剩余 0%']]){
  const sent=await api('/api/conversations/'+cid+'/messages',{text:'@设备双查询 '+question,client_id:crypto.randomUUID(),calls:[{agent_id:device,input:{text:question}}]});
  const until=Date.now()+5000;
  let task=await api('/api/tasks/'+sent.task_ids[0]);
  while(['running','queued'].includes(task.status)&&Date.now()<until){await new Promise(r=>setTimeout(r,30));task=await api('/api/tasks/'+sent.task_ids[0]);}
  assert.equal(task.status,'completed');assert.ok(task.output.message.includes(expected));
  assert.ok((await api('/api/bootstrap')).conversations[0].messages.some(m=>m.sender_id===device&&m.text===task.output.message));
 }
 assert.ok(observed.every(([method,path])=>method==='GET'&&path!=='/print'));
});

test('直接粘贴完整接口或主机地址，保留预设前缀和只读查询参数',()=>{
 const presets=[{name:'打印助手',url:'http://printer.example.test:8765/api',path:'/state'}];
 const printer=serviceAddress('printer.example.test:8765/api',presets);assert.equal(printer.path,'/state');assert.equal(printer.name,'打印助手');
 const query=serviceAddress('http://printer.example.test:8765/api/lookup?q=耗材',presets);
 assert.equal(query.url,presets[0].url);assert.equal(query.path,'/lookup');assert.equal(query.param,'q');assert.equal(query.sample,'耗材');
 assert.equal(serviceAddress('reports.example.test/status',[]).url,'https://reports.example.test');
 assert.equal(serviceAddress('https://reports.example.test/v2/openapi.json',[]).url,'https://reports.example.test/v2');
 assert.throws(()=>serviceAddress('https://reports.example.test/status?token=example',[]));
});

test('Windows 打印机只接收两条固定查询指令并向原对话返回对应的回执',async t=>{
 const calls=[];
 let mismatch=false;
 const windows=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
  calls.push({method:req.method,path:req.url,body,auth:req.headers.authorization});
  const action=body.instruction==='查询打印机状态'?'status':'toner';
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({action:mismatch?'print':action,message:action==='status'?'设备已就绪':'剩余 0%'}));
 });
 await new Promise(resolve=>windows.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>windows.close(resolve)));
 const url='http://127.0.0.1:'+windows.address().port;
 const preset={name:'Windows 打印机',category:'device',adapter:'windows-printer',url,path:'/v1/printer/status',
  queries:[{name:'耗材',path:'/v1/printer/toner',keywords:['碳粉','耗材']}]};
 const app=await startServer({port:0,databasePath:':memory:',references:false,servicePresets:JSON.stringify([preset])});
 t.after(()=>app.close());
 let cookie='';
 async function api(path,body,expected){
  const response=await fetch(app.url+path,{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json','x-zhiwu-client':'web'},body:body&&JSON.stringify(body)});
  if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  const value=await response.json();
  if(expected)assert.equal(response.status,expected);else assert.ok(response.ok,JSON.stringify(value));
  return value;
 }
 await api('/api/auth/register',{name:'联调',email:'printer@example.test',password:'Printer-service-test-123'});
 const {workspace}=await api('/api/bootstrap');
 const {presets}=await api('/api/service-agents/presets?workspace_id='+workspace.id);
 const address=serviceAddress(url+'/v1/commands',presets);
 assert.equal(address.path,preset.path);
 assert.throws(()=>serviceAddress(url+'/v1/commands?q=anything',presets));
 const config={workspace_id:workspace.id,url,name:preset.name,path:address.path,api_key:'printer-test-token'};
 mismatch=true;
 assert.equal((await api('/api/service-agents/verify',config,502)).error.code,'SERVICE_RESPONSE');
 mismatch=false;
 const {agent_id}=await api('/api/service-agents/connect',config);
 const {id:cid}=await api('/api/conversations',{workspace_id:workspace.id,kind:'direct',name:'查询',members:[agent_id]});
 const ask=async(text)=>{
  const {task_ids}=await api('/api/conversations/'+cid+'/messages',{text,client_id:crypto.randomUUID(),calls:[{agent_id,input:{text}}]});
  for(let i=0;i<100;i++){
   const task=await api('/api/tasks/'+task_ids[0]);
   if(task.status==='completed')return task.output.message;
   assert.notEqual(task.status,'failed');
   await new Promise(resolve=>setTimeout(resolve,40));
  }
  assert.fail('聊天任务超时');
 };
 const before=calls.length;
 assert.equal(await ask('请查查现在的状态'), '设备已就绪');
 assert.equal(await ask('耗材还剩多少，附件路径是 secret.pdf？'), '剩余 0%');
 assert.match(await ask('帮我打印附件'),/当前支持查询/);
 assert.deepEqual(calls.slice(before).map(c=>c.body),[{instruction:'查询打印机状态'},{instruction:'查询黑色碳粉余量'}]);
 assert.ok(calls.every(c=>c.method==='POST'&&c.path==='/v1/commands'&&c.auth==='Bearer printer-test-token'));
 const chat=(await api('/api/bootstrap')).conversations.find(c=>c.id===cid);
 assert.ok(chat.messages.some(m=>m.sender_id===agent_id&&m.text==='剩余 0%'));
});
