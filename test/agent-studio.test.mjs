import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startServer} from '../server/node.mjs';
import {invokeFunction} from '../extensions/managed-llm/provider.mjs';
import {createGateway} from '../extensions/agent-studio/gateway.mjs';
import {runHarness} from '../extensions/agent-studio/harness.mjs';
import {blank,templateFor} from '../extensions/agent-studio/blueprint.mjs';

const root='/api/agent-studio/sessions';
async function fixture(t,env={LLM_MOCK_MODE:'true'}){
 const app=await startServer({port:0,databasePath:':memory:',references:false,studioEnv:env});t.after(()=>app.close());
 async function account(name){
  const res=await fetch(app.url+'/api/auth/register',{method:'POST',headers:{'content-type':'application/json','x-zhiwu-client':'web'},body:JSON.stringify({email:name+'@example.test',password:'Studio-test-2026!',name})});
  assert.equal(res.status,200);return res.headers.get('set-cookie').split(';')[0];
 }
 const cookie=await account('owner');
 async function req(path,data,session=cookie){
  const r=await fetch(app.url+path,{method:data===undefined?'GET':'POST',headers:{cookie:session,'x-zhiwu-client':'web','content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
  return {code:r.status,data:await r.json()};
 }
 async function api(...args){const {code,data}=await req(...args);assert.ok(code<300,JSON.stringify(data));return data;}
 const state=await api('/api/bootstrap'),wid=state.workspace.id,cid=state.conversations[0].id;
 return {app,req,api,account,wid,cid,create:()=>api(root,{workspace_id:wid})};
}
async function ticket(api,cid,agent,text){
 await api('/api/conversations/'+cid+'/members',{members:[agent]});
 const sent=await api('/api/conversations/'+cid+'/messages',{client_id:crypto.randomUUID(),text:'@分身 '+text,calls:[{agent_id:agent,input:{text}}]});
 return sent.task_ids[0];
}
async function waitTask(api,id,states){
 const end=Date.now()+8000;
 do{const task=await api('/api/tasks/'+id);if(states.includes(task.status))return task;await new Promise(r=>setTimeout(r,40));}while(Date.now()<end);
 assert.fail('task did not reach '+states.join('/'));
}
test('多轮量体、重开、修订失效、发布和群聊执行同一套翻译规则',async t=>{
 const {api,req,create,account,cid}=await fixture(t);
 const session=await create(),path=root+'/'+session.draft.id;
 const other=await account('other');assert.equal((await req(path,undefined,other)).code,404);
 let state=session;
 for(const msg of ['我要中英翻译','实验室对话中的问句和命令也要翻译','只在群里叫它时翻译','采购和对外发送先问我']){
  const previous=state;state=await api(path+'/chat',{message:msg,revision:state.revision});
  assert.equal(state.revision,previous.revision+1);assert.equal(state.messages.length,2*state.revision);
 }
 assert.equal(state.readiness_score,100);assert.equal((await api(path)).draft.name,'中英翻译助手');
 assert.equal((await req(path+'/publish',{})).code,409);assert.equal((await req(path+'/draft',{revision:1,patch:{name:'stale'}})).code,409);
 const sample=(await api(path+'/fitting-room/cases',{})).cases[0].input;
 const tested=await api(path+'/fitting-room/run',{test_input:sample});assert.equal(tested.reply,'Can we meet tomorrow at 3 p.m.?');
 await api(path+'/chat',{message:'用商务英语，保留项目编号'});
 assert.equal((await req(path+'/publish',{})).code,409);
 await api(path+'/fitting-room/run',{test_input:sample});
 const published=await api(path+'/publish',{});assert.equal((await api(path+'/publish',{})).agent_id,published.agent_id);
 const id=await ticket(api,cid,published.agent_id,sample);const done=await waitTask(api,id,['failed','completed']);
 assert.equal(done.output.message,tested.reply);assert.ok((await api('/api/bootstrap')).conversations[0].messages.some(m=>m.sender_id===published.agent_id&&m.text===tested.reply));
});
test('设备阈值、隔离沙盒、L3 拦截、同款投影与跨空间访问控制',async t=>{
 const {app,api,req,create,account,wid,cid}=await fixture(t);
 const start=await create(),p=root+'/'+start.draft.id;
 for(const msg of ['设备分身','打印机耗材和报错 E04','低于 10% 提醒','购买碳粉必须得到批准'])await api(p+'/chat',{message:msg});
 const {draft}=await api(p+'/draft',{patch:{device_profile:{mode:'virtual',model:'HP-private-123',location:'私有房间314',warranty_until:'2027-01-01',mock_properties:{toner:50}},persona_prompt:'设备值班助手，设备 ID SN-private-999。负责人邮箱 secret@example.test。',skills:[{id:'private-manual',name:'耗材诊断',description:'处理指定设备耗材',sop_markdown:'核对耗材读数。位于私有房间314。序列号 SN-private-999。api_key=fixture-hidden-xxx。碳粉不足时建议补充。'}]}});
 const before=app.db.sqlite.prepare('SELECT COUNT(*) n FROM tasks').get().n;
 const sample=()=>api(p+'/fitting-room/run',{simulated_event:{type:'device_event',description:'碳粉剩余 4%',properties:{toner:4}}});
 const match=await sample();assert.equal(match.simulated_device_state.toner,4);assert.ok(match.triggered_condition);assert.equal(match.tool_calls[0].status,'simulated');
 await api(p+'/chat',{message:'阈值改为 3%'});assert.equal((await sample()).triggered_condition,null);
 const blocked=await api(p+'/fitting-room/run',{test_input:'请直接购买一盒碳粉'});assert.equal(blocked.status,'approval_required');assert.equal(blocked.tool_calls[0].status,'held');
 assert.equal(app.db.sqlite.prepare('SELECT COUNT(*) n FROM tasks').get().n,before);
 const pub=await api(p+'/publish',{share_as_template:true});assert.ok(pub.shared);assert.equal((await api(p)).draft.status,'published');
 const other=await account('member');const invite=await api('/api/invitations',{workspace_id:wid});
 assert.equal((await req(root,{workspace_id:(await api('/api/bootstrap',undefined,other)).workspace.id,from_template_id:draft.id},other)).code,404);
 await api('/api/workspaces/join',{code:invite.code},other);
 const templates=(await api('/api/agent-studio/templates?workspace_id='+wid,undefined,other)).templates;
 const teammate=await api('/api/bootstrap?workspace_id='+wid,undefined,other);assert.ok(!teammate.agents.some(a=>a.id===pub.agent_id));
 assert.equal(templates.length,1);assert.doesNotMatch(JSON.stringify(templates),/314|private|secret@|fixture-hidden|2027/);assert.match(templates[0].skills[0].sop_markdown,/核对耗材读数/);
 const clone=await api(root,{workspace_id:wid,from_template_id:draft.id},other);assert.equal(clone.draft.status,'draft');assert.notEqual(clone.draft.id,draft.id);
 assert.equal((await req(p+'/connection',undefined,other)).code,404);
 const id=await ticket(api,cid,pub.agent_id,'请购买一盒碳粉');await waitTask(api,id,['waiting_approval']);
 await api('/api/tasks/'+id+'/signals',{signal_id:crypto.randomUUID(),payload:{approved:false}});
 assert.match((await waitTask(api,id,['completed'])).output.message,/取消/);
 const rid=await ticket(api,cid,pub.agent_id,'申购 450 元硒鼓');await waitTask(api,rid,['waiting_approval']);
 const rejected={signal_id:crypto.randomUUID(),decision:'rejected',comment:'请先核实库存',payload:{}};
 await api('/api/tasks/'+rid+'/signals',rejected);
 assert.ok((await api('/api/tasks/'+rid+'/signals',rejected)).deduplicated);
 const closed=await api('/api/tasks/'+rid);assert.equal(closed.status,'canceled');assert.equal(closed.progress.decision,'rejected');assert.equal(closed.events.at(-1).payload.comment,rejected.comment);
 const alerts=await api('/api/notifications?workspace_id='+wid);
 const resolved=alerts.notifications.find(n=>n.task_id===rid&&n.kind==='waiting_approval');assert.ok(resolved.read_at);assert.equal(resolved.body,'审批已拒绝');assert.equal(resolved.title,'申购 450 元硒鼓');
 const approvedId=await ticket(api,cid,pub.agent_id,'请购买碳粉');await waitTask(api,approvedId,['waiting_approval']);
 await api('/api/tasks/'+approvedId+'/signals',{signal_id:crypto.randomUUID(),decision:'approved',comment:'已核对预算',payload:{}});
 await waitTask(api,approvedId,['completed']);
 assert.ok((await api('/api/notifications?workspace_id='+wid)).notifications.find(n=>n.task_id===approvedId&&n.kind==='waiting_approval').read_at);

});
test('真实兼容协议传入指定工具、角色和选中的 SOP，缺少 Key 给出配置提示',async t=>{
 const calls=[];
 const provider=http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);const payload=JSON.parse(Buffer.concat(chunks));const responses=req.url.endsWith('/responses');
  const name=responses?payload.tool_choice.name:payload.tool_choice.function.name;
  const instruction=responses?payload.instructions:payload.messages[0].content;
  const input=JSON.parse(responses?payload.input:payload.messages[1].content);calls.push({name,instruction,input,header:req.headers.authorization});
  const args=JSON.stringify(name==='plan_run'?{skill_ids:['translator'],trigger_index:-1,actions:[],guard_level:'L1',rule:''}:{reply:'Translation from upstream'});
  res.setHeader('content-type','application/json');res.end(JSON.stringify(responses?{status:'completed',output:[{type:'function_call',name,arguments:args}]}:{choices:[{message:{tool_calls:[{function:{name,arguments:args}}]}}]}));
 });await new Promise(r=>provider.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>provider.close(r)));
 const draft={...blank('agt_x'),...templateFor({name:'翻译',summary:'',category:'professional',allowed_tools:['reply'],triggers:[{type:'manual'}]})};
 draft.skills.push({id:'unrelated',name:'其他',description:'其他任务',sop_markdown:'仅供其他任务的完整说明'});
 for(const protocol of ['responses','chat_completions']){
  const gateway=createGateway({LLM_API_KEY:'fixture-key',LLM_BASE_URL:'http://127.0.0.1:'+provider.address().port+'/v1',LLM_MODEL:'fixture',LLM_WIRE_API:protocol},invokeFunction);
  const r=await runHarness(gateway,draft,{input:'原文'});assert.equal(r.reply,'Translation from upstream');assert.deepEqual(r.loaded_skills,['逐句翻译']);
  assert.ok(calls.at(-1).instruction.includes(draft.persona_prompt));assert.equal(calls.at(-1).input.skills.length,1);assert.ok(calls.at(-1).input.skills[0].sop_markdown.includes('译'));assert.equal(calls.at(-1).header,'Bearer fixture-key');
 }
 const {api,req,create}=await fixture(t,{});const session=await create();const bad=await req(root+'/'+session.draft.id+'/chat',{message:'翻译'});
 assert.equal(bad.code,503);assert.match(bad.data.error.message,/LLM_API_KEY/);assert.equal((await api(root+'/'+session.draft.id)).revision,0);
});
test('自定义 L3 规则由执行器拦截，测试用例中也不能越权',async()=>{
 const d={...blank('agt_tool'),...templateFor({name:'行政助手',summary:'',category:'admin',allowed_tools:['reply','work_item.create'],triggers:[{type:'manual'}]})};
 d.guardrails.L3_approval_required=['创建工作单前必须确认'];
 const tool='work_item.create',plan={skill_ids:[],trigger_index:-1,actions:[{tool,reason:'处理事项'}],guard_level:'L1',rule:''};
 const model={call:async name=>{assert.equal(name,'plan_run');return plan;}};
 const args={input:'请新建一个工作单',live:()=>assert.fail('审批前不能写入')};
 const r=await runHarness(model,d,args);assert.equal(r.status,'approval_required');assert.deepEqual(r.loaded_skills,['会议协调']);assert.equal(r.tool_calls[0].status,'held');
 d.guardrails.L3_approval_required=['付款需同意'];d.allowed_tools=['reply'];assert.equal((await runHarness(model,d,args)).status,'denied');
});
test('设备连接器按会话读取上报状态，私有资源不能经群聊泄露',async t=>{
 const {app,api,req,wid,create,cid}=await fixture(t);
 const session=await create(),p=root+'/'+session.draft.id;
 const device=await api('/api/agents',{workspace_id:wid,manifest:{schema_version:'1.0',agent_key:'device.fixture',version:'1.0.0',name:'已接入设备',metadata:{category:'device'},capabilities:[{id:'device.status',name:'状态',input_schema:{type:'object'},output_schema:{type:'object'}}]}});
 const privateResource=await api('/api/resources',{workspace_id:wid,name:'个人耗材',agent_id:device.agent_id,scope:'private',type:'打印机'});
 let res=await fetch(app.url+'/api/agent/resources/report',{method:'POST',headers:{Authorization:'Bearer '+device.token,'Content-Type':'application/json'},body:JSON.stringify({resource_id:privateResource.id,event_id:'studio-fixture',status:'available',attributes:{toner:73}})});assert.equal(res.status,200);
 for(const msg of ['给设备做分身','看打印机碳粉和故障','碳粉低于10%主动提醒','购买耗材需本人审批'])await api(p+'/chat',{message:msg});
 await api(p+'/fitting-room/run',{test_input:'查看状态'});await api(p+'/publish',{});
 assert.equal((await req(p+'/connection',{kind:'device',device_id:'unknown'})).code,403);
 await api(p+'/connection',{kind:'device',device_id:device.agent_id});
 assert.equal((await api(p)).draft.device_profile.mode,'real');
 let tid=await ticket(api,cid,session.draft.id,'查看设备状态');let result=await waitTask(api,tid,['completed']);assert.doesNotMatch(result.output.message,/73|个人耗材/);
 const dm=await api('/api/conversations',{workspace_id:wid,kind:'direct',name:'设备会话',members:[session.draft.id]});
 tid=await ticket(api,dm.id,session.draft.id,'查看设备状态');result=await waitTask(api,tid,['completed']);assert.match(result.output.message,/73/);
});
test('发布后才能绑定自定义模型，网关需通过函数调用检查，密钥加密保存',async t=>{
 let supportsTools=false;
 const provider=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const payload=JSON.parse(Buffer.concat(chunks));res.setHeader('Content-Type','application/json');
  if(!payload.tools?.length||!supportsTools){res.end(JSON.stringify({output_text:'OK'}));return;}
  const name=payload.tool_choice.name;
  const data=name==='verify_connection'?{ok:true}:name==='plan_run'?{skill_ids:[],trigger_index:-1,actions:[],guard_level:'L1',rule:''}:{reply:'由绑定模型完成的翻译'};
  res.end(JSON.stringify({output:[{type:'function_call',name,arguments:JSON.stringify(data)}]}));
 });await new Promise(r=>provider.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>provider.close(r)));
 const {app,api,req,create,cid}=await fixture(t);const session=await create(),p=root+'/'+session.draft.id;
 const config={deployment:'intranet',protocol:'responses',model_name:'connection-fixture',base_url:'http://127.0.0.1:'+provider.address().port+'/v1',api_key:'synthetic-studio-api-credential'};
 assert.ok((await req(p+'/connection',{kind:'model',config})).code>=400);
 for(const message of ['英语翻译','翻译问题','只在点名时工作','花钱之前先问我'])await api(p+'/chat',{message});
 await api(p+'/fitting-room/run',{test_input:'明天下午三点开会，可以吗？'});await api(p+'/publish',{share_as_template:true});
 assert.equal((await req(p+'/connection',{kind:'model',config})).code,400);supportsTools=true;
 await api(p+'/connection',{kind:'model',config});assert.equal((await api(p+'/connection')).custom_model,true);
 const stored=app.db.sqlite.prepare('SELECT * FROM agent_model_configs WHERE agent_id=?').get(session.draft.id);
 assert.ok(stored.api_key_enc);assert.ok(!JSON.stringify(stored).includes(config.api_key));
 const id=await ticket(api,cid,session.draft.id,'请处理这句话');assert.equal((await waitTask(api,id,['completed'])).output.message,'由绑定模型完成的翻译');
 await api(p+'/connection',{kind:'default_model'});assert.equal((await api(p+'/connection')).custom_model,false);
});

test('编辑在独立草稿试测，复用原 Agent 和共享范围，保存版本记录',async t=>{
 const {api,req,create,account,wid,app}=await fixture(t);
 const seed=await create(),id=seed.draft.id,p=root+'/'+id;
 for(const message of ['英语翻译','翻译问题','只在点名时工作','花钱之前先问'])await api(p+'/chat',{message});
 await api(p+'/fitting-room/run',{test_input:'明天下午三点开会，可以吗？'});
 await api(p+'/publish',{scope:'team',share_as_template:false});
 const other=await account('editor-peer');const invite=await api('/api/invitations',{workspace_id:wid});
 await api('/api/workspaces/join',{code:invite.code},other);
 const directory=()=>api('/api/bootstrap?workspace_id='+wid,undefined,other);
 assert.equal((await directory()).agents.find(a=>a.id===id).scope,'team');
 assert.equal((await req(p+'/edit',{},other)).code,404);
 const edit=await api(p+'/edit',{}),path=root+'/'+edit.draft.id;
 assert.equal((await api(p+'/edit',{})).draft.id,edit.draft.id);
 await api(path+'/draft',{patch:{name:'实验室翻译',summary:'负责团队翻译'}});
 assert.notEqual((await directory()).agents.find(a=>a.id===id).name,'实验室翻译');
 assert.equal((await req(path+'/publish',{})).code,409);
 await api(path+'/fitting-room/run',{test_input:'明天下午三点开会，可以吗？'});
 const done=await api(path+'/publish',{scope:'team',share_as_template:true});assert.equal(done.agent_id,id);
 assert.equal((await api(path+'/publish',{})).agent_id,id);
 const member=(await directory()).agents.find(a=>a.id===id);assert.equal(member.version,'1.0.1');assert.equal(member.name,'实验室翻译');assert.equal(member.is_shared_template,1);
 const archive=JSON.parse(app.db.sqlite.prepare('SELECT blueprint FROM studio_versions WHERE agent_id=? AND version=?').get(id,'1.0.0').blueprint);assert.equal(archive.name,'中英翻译助手');
 assert.equal((await api('/api/agent-studio/templates?workspace_id='+wid,undefined,other)).templates.length,1);
});

test('能力卡写入执行规则，移除卡片按来源撤销授权，定制与发布沿用同一草稿',async t=>{
 const {api,req,create,cid}=await fixture(t),seed=await create(),p=root+'/'+seed.draft.id;
 assert.ok(seed.cards.some(c=>c.id==='work'));
 await api(p+'/draft',{patch:{name:'实验室助手',allowed_tools:['notify']}});
 const card=(id,enabled,extra={})=>api(p+'/card',{card_id:id,enabled,...extra});
 const first=await card('translate',true);assert.equal(first.draft.name,'实验室助手');assert.equal(first.readiness_score,100);
 assert.match(first.draft.skills[0].sop_markdown,/只输出译文/);
 assert.equal((await card('translate',true)).revision,first.revision);
 assert.equal((await req(p+'/card',{card_id:'work',enabled:true,revision:0})).code,409);
 await card('work',true);await card('notify',true);await card('notify',false);
 const state=await card('work',false);
 assert.deepEqual(state.draft.allowed_tools,['notify','reply']);
 await api(p+'/fitting-room/run',{test_input:'明天下午三点开会，可以吗？'});
 const updated=await card('minutes',true);assert.equal(updated.tested_revision,null);
 assert.equal((await req(p+'/publish',{})).code,409);
 await card('minutes',false);
 const test=await api(p+'/fitting-room/run',{test_input:'明天下午三点开会，可以吗？'});
 assert.match(test.reply,/Can we meet/);
 const done=await api(p+'/publish',{}),id=await ticket(api,cid,done.agent_id,'明天下午三点开会，可以吗？');
 assert.match((await waitTask(api,id,['completed'])).output.message,/Can we meet/);
});

test('指定成员范围随草稿保存、发布及换人，只给授权的频道成员调用',async t=>{
 const {api,req,account,create,wid,cid}=await fixture(t);
 const invite=await api('/api/invitations',{workspace_id:wid,max_uses:2});
 const ada=await account('ada'),ben=await account('ben'),visitor=await account('visitor');
 for(const cookie of [ada,ben])await api('/api/workspaces/join',{code:invite.code},cookie);
 const userId=async cookie=>(await api('/api/bootstrap',undefined,cookie)).user.id;
 const adaId=await userId(ada),benId=await userId(ben),outsideId=await userId(visitor);
 const seed=await create(),sid=seed.draft.id,p=root+'/'+sid;
 const grant=id=>({scope:'members',member_ids:[id]});
 for(const ids of [[],[outsideId],[adaId,outsideId],[await userId(undefined)]]){
  assert.equal((await req(p+'/draft',{sharing:{scope:'members',member_ids:ids}})).code,400);
 }
 await api(p+'/draft',{patch:{name:'翻译伙伴'},sharing:grant(adaId)});
 await api(p+'/card',{card_id:'translate',enabled:true});
 assert.deepEqual((await api(p)).sharing,{...grant(adaId),groups:[]});
 const sample='明天下午三点开会，可以吗？';
 const run=path=>api(path+'/fitting-room/run',{test_input:sample});
 await run(p);const released=await api(p+'/publish',{share_as_template:true});
 assert.equal(released.scope,'members');
 const sharingPath='/api/agents/'+sid+'/sharing';
 assert.deepEqual((await api(sharingPath)).member_ids,[adaId]);
 const visible=async cookie=>(await api('/api/bootstrap?workspace_id='+wid,undefined,cookie)).agents.some(a=>a.id===sid);
 assert.ok(await visible(ada));assert.ok(!await visible(ben));
 const template=(await api('/api/agent-studio/templates?workspace_id='+wid,undefined,ben)).templates[0];
 assert.ok(template);assert.ok(!JSON.stringify(template).includes(adaId));
 const dm=await api('/api/conversations',{workspace_id:wid,kind:'direct',name:'翻译伙伴',members:[sid]},ada);
 assert.equal((await req('/api/conversations',{workspace_id:wid,kind:'direct',name:'翻译伙伴',members:[sid]},ben)).code,404);
 const call=async(cookie,chatId)=>req('/api/conversations/'+chatId+'/messages',{client_id:crypto.randomUUID(),text:sample,calls:[{agent_id:sid,input:{text:sample}}]},cookie);
 await api('/api/conversations/'+cid+'/members',{members:[sid]},ada);
 for(const chatId of [cid,dm.id]){
  const result=await call(ada,chatId);assert.equal(result.code,201);
  const details=await waitTask((path)=>api(path,undefined,ada),result.data.task_ids[0],['completed','failed']);
  assert.equal(details.output.message,'Can we meet tomorrow at 3 p.m.?');
 }
 assert.equal((await call(ben,cid)).code,404);
 assert.equal((await req(sharingPath,{scope:'team'},ada)).code,403);
 const editing=await api(p+'/edit',{}),edit=root+'/'+editing.draft.id;
 assert.deepEqual(editing.sharing.member_ids,[adaId]);
 await api(edit+'/draft',{sharing:grant(benId)});assert.ok(await visible(ada));assert.ok(!await visible(ben));
 await run(edit);await api(edit+'/publish',{});
 assert.ok(!await visible(ada));assert.ok(await visible(ben));assert.equal((await call(ada,dm.id)).code,404);
 assert.equal((await call(ben,cid)).code,201);
 await api(sharingPath,{scope:'private'});assert.ok(!await visible(ben));
 await api(sharingPath,{scope:'team'});assert.ok(await visible(ben));assert.ok(await visible(ada));
});

test('能力卡与对话联动、点选微调和页内试用沿用真实草稿且不会完成发布前试测',async t=>{
 const {api,req,create}=await fixture(t),p=root+'/'+(await create()).draft.id;
 const ask=message=>api(p+'/chat',{message}),choice=(id,key,value)=>api(p+'/adjust',{kind:'option',id,key,value});
 let state=await ask('请帮我添加中英翻译');assert.equal(state.messages.at(-1).card_id,'translate');
 assert.deepEqual((await api(p)).messages,state.messages);
 assert.equal((await api(p+'/card',{card_id:'translate',enabled:true})).revision,state.revision);
 await choice('translate','tone','商务正式');state=await choice('translate','format','中英对照');
 assert.match(state.draft.skills[0].sop_markdown,/译文风格：商务正式/);
 const input='明天下午三点开会，可以吗？';
 let demo=await api(p+'/preview',{revision:state.revision,test_input:input});
 assert.match(demo.reply,/明天下午三点.*\nWould 3 p.m./);assert.equal((await api(p)).tested_revision,null);
 assert.equal((await req(p+'/publish',{})).code,409);
 state=await choice('translate','tone','群内自然口语');assert.doesNotMatch(state.draft.skills[0].sop_markdown,/译文风格：商务正式/);
 demo=await api(p+'/preview',{test_input:input});assert.match(demo.reply,/Does 3 tomorrow/);
 state=await ask('移除「中英翻译」');assert.ok(!state.draft.skills.length);assert.equal((await req(p+'/preview',{test_input:input})).code,409);
 assert.equal((await req(p+'/adjust',{kind:'option',id:'translate',key:'abbr',value:'保留原样'})).code,400);
});
test('一键装配、故障联动、逐项审批与撤卡同步，试用仅模拟',async t=>{
 const {api,req,create,app}=await fixture(t),p=root+'/'+(await create()).draft.id;
 await api(p+'/draft',{patch:{category:'device',name:'设备值班'}});
 const setup=d=>api(p+'/adjust',d);await setup({kind:'bundle'});
 await setup({kind:'link',value:'linked'});
 const preview=()=>api(p+'/preview',{scenario:'device_fault',test_input:'设备故障 E04'});
 let demo=await preview();assert.deepEqual(demo.tool_calls.map(c=>c.tool),['device.status','notify','work_item.create']);
 await setup({kind:'option',id:'work',key:'approval',value:'每次建单先确认'});
 demo=await preview();assert.equal(demo.status,'approval_required');assert.ok(demo.tool_calls.every(c=>c.status==='held'));
 assert.equal(app.db.sqlite.prepare('SELECT count(*) n FROM work_items').get().n,0);
 await setup({kind:'option',id:'work',key:'approval',value:'超 300 元先确认'});
 const budget=amount=>api(p+'/preview',{scenario:'device_fault',test_input:'报修预算 '+amount+' 元'});
 assert.equal((await budget(450)).status,'approval_required');assert.equal((await budget(200)).status,'completed');
 assert.equal((await req(p+'/adjust',{kind:'guard',id:'purchase',value:'自动执行'})).code,400);
 const removed=await api(p+'/card',{card_id:'work',enabled:false});
 assert.equal(removed.designer.linked,false);assert.ok(!removed.draft.allowed_tools.includes('work_item.create'));
 assert.ok(!removed.draft.triggers.some(t=>t.condition==='设备报告故障'));
});

test('参考资料随消息保存；清空的模型动作列表也遵守回复前审批',async t=>{
 const {api,req,create}=await fixture(t),s=await create(),p=root+'/'+s.draft.id;
 const references=[{name:'内部术语.md',excerpt:'API 统一译为应用程序接口。'}];
 const input='根据参考资料调整专业术语。';
 const chat=await api(p+'/chat',{message:input,references});
 assert.deepEqual(chat.messages[0],{role:'user',content:input,references});assert.deepEqual((await api(p)).messages,chat.messages);
 assert.equal((await req(p+'/chat',{message:input,references:[{}]})).code,400);
 const d=(await api(p+'/card',{card_id:'translate',enabled:true})).draft;
 d.guardrails.L3_approval_required=['回复咨询：先问过我'];
 let requests=0;
 const model={call:async name=>{assert.equal(name,'preview_text');requests++;return {tools:[],level:'L1',rule:'',reply:'需先确认的回复'};}};
 const result=await runHarness(model,d,{input:'会议几点？',preview:true});
 assert.equal(requests,1);assert.equal(result.status,'approval_required');assert.doesNotMatch(result.reply,/需先确认的回复/);
});
