import test from 'node:test';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
const headers={'Content-Type':'application/json','x-zhiwu-client':'web'};
const manifest=(key='example.echo',effect='read')=>({schema_version:'1.0',agent_key:key,name:key,version:'1.0.0',description:'An independently registered capability',metadata:{category:'new-business'},capabilities:[{id:'echo',name:'Echo capability',effect,input_schema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false},output_schema:{type:'object',properties:{echo:{type:'string'}},required:['echo'],additionalProperties:false}}]});
async function request(app,route,{cookie,agentToken,method='GET',body}={}){const r=await fetch(app.url+route,{method,headers:{...headers,...(cookie?{cookie}:{}),...(agentToken?{Authorization:'Bearer '+agentToken}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:r.status,value:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function register(app,name){const r=await request(app,'/api/auth/register',{method:'POST',body:{name,email:name+'@example.com',password:'correct-horse-battery-staple'}});assert.equal(r.status,200,JSON.stringify(r.value));return {cookie:r.cookie,user:r.value.user,wid:r.value.workspace_id};}
async function bootstrap(app,user){return (await request(app,'/api/bootstrap?workspace_id='+user.wid,{cookie:user.cookie})).value;}
async function message(app,user,cid,agentId,clientId=crypto.randomUUID(),text='hello'){return request(app,`/api/conversations/${cid}/messages`,{method:'POST',cookie:user.cookie,body:{text,client_id:clientId,calls:agentId?[{agent_id:agentId,capability_id:'echo',input:{text}}]:[]}});}
async function addAgent(app,user,cid,m=manifest()){const r=await request(app,'/api/agents',{method:'POST',cookie:user.cookie,body:{workspace_id:user.wid,manifest:m,scope:'team'}});assert.equal(r.status,201,JSON.stringify(r.value));const joined=await request(app,`/api/conversations/${cid}/members`,{method:'POST',cookie:user.cookie,body:{members:[r.value.agent_id]}});assert.equal(joined.status,200);return r.value;}
const poll=(app,a)=>request(app,'/api/agent/poll',{method:'POST',agentToken:a.token,body:{}});
const report=(app,a,job,type,payload,event_id=crypto.randomUUID())=>request(app,'/api/agent/events',{method:'POST',agentToken:a.token,body:{task_id:job.task_id,lease_token:job.lease_token,type,payload,event_id}});

test('真实多用户群聊、接入契约、任务回传与授权边界',async t=>{const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());const alice=await register(app,'alice'),bob=await register(app,'bob'),outsider=await register(app,'outsider');const initial=await bootstrap(app,alice),cid=initial.conversations[0].id;let a,job,taskId;
 await t.test('匿名请求不能读取聊天',async()=>assert.equal((await request(app,'/api/bootstrap')).status,401));
 await t.test('邀请另一个真实账号加入同一空间',async()=>{const invite=await request(app,'/api/invitations',{method:'POST',cookie:alice.cookie,body:{workspace_id:alice.wid,max_uses:1}});const joined=await request(app,'/api/workspaces/join',{method:'POST',cookie:bob.cookie,body:{code:invite.value.code}});assert.equal(joined.status,200);bob.wid=joined.value.workspace_id;assert.equal(bob.wid,alice.wid);const reused=await request(app,'/api/workspaces/join',{method:'POST',cookie:outsider.cookie,body:{code:invite.value.code}});assert.equal(reused.status,400);assert.equal((await request(app,'/api/bootstrap?workspace_id='+alice.wid,{cookie:outsider.cookie})).status,404);});
 await t.test('一个账号发送的消息能被另一个账号读到',async()=>{assert.equal((await message(app,alice,cid,null,'normal-message','真实群聊消息')).status,201);assert.equal((await bootstrap(app,bob)).conversations[0].messages.at(-1).text,'真实群聊消息');assert.equal((await bootstrap(app,alice)).tasks.length,0);});
 await t.test('非群成员不能读取或写入会话',async()=>{const privateGroup=await request(app,'/api/conversations',{method:'POST',cookie:alice.cookie,body:{workspace_id:alice.wid,name:'private',members:[]}});assert.equal((await request(app,`/api/conversations/${privateGroup.value.id}/messages`,{cookie:bob.cookie})).status,404);assert.equal((await message(app,bob,privateGroup.value.id,null,'forbidden')).status,404);});
 await t.test('注册独立 Agent 只向维护者返回一次凭证',async()=>{a=await addAgent(app,alice,cid);assert.match(a.token,/^zw_agent_/);const state=await bootstrap(app,bob);assert.ok(state.agents.some(x=>x.id===a.agent_id));assert.ok(!JSON.stringify(state).includes(a.token));assert.ok(!JSON.stringify(state).includes('token_hash'));});
 await t.test('Schema 阻止错误输入，消息与任务均不入库',async()=>{const result=await request(app,`/api/conversations/${cid}/messages`,{method:'POST',cookie:alice.cookie,body:{text:'bad input',client_id:'bad-schema',calls:[{agent_id:a.agent_id,input:{text:7}}]}});assert.equal(result.status,422);assert.equal((await bootstrap(app,alice)).tasks.length,0);});
 await t.test('消息幂等键阻止重复任务及参数冲突',async()=>{const [x,y]=await Promise.all([message(app,alice,cid,a.agent_id,'same-message'),message(app,alice,cid,a.agent_id,'same-message')]);assert.equal(x.status,201);assert.equal(y.status,201);assert.equal((await bootstrap(app,alice)).tasks.length,1);assert.equal((await message(app,alice,cid,a.agent_id,'same-message','different')).status,409);taskId=x.value.task_ids[0];});
 await t.test('并发领取只发出一份有效租约',async()=>{const [x,y]=await Promise.all([poll(app,a),poll(app,a)]);const jobs=[x.value.job,y.value.job].filter(Boolean);assert.equal(jobs.length,1);job=jobs[0];assert.equal(job.task_id,taskId);assert.deepEqual(job.input,{text:'hello'});});
 await t.test('不同 Agent 的凭证不能更新此任务',async()=>{const other=await addAgent(app,alice,cid,manifest('example.other'));assert.equal((await report(app,other,job,'progress',{percent:10})).status,404);});
 await t.test('进度真实写入数据库并出现在任务视图',async()=>{assert.equal((await report(app,a,job,'progress',{percent:50,message:'正在处理'})).status,200);assert.equal((await bootstrap(app,bob)).tasks.find(x=>x.id===job.task_id).progress.percent,50);});
 await t.test('输出不匹配 Schema 时不能报完成',async()=>{assert.equal((await report(app,a,job,'completed',{output:{wrong:true}})).status,422);assert.equal((await bootstrap(app,alice)).tasks.find(x=>x.id===job.task_id).status,'running');});
 await t.test('重复完成回调只产生一份结果消息',async()=>{const eventId='complete-once';const payload={output:{echo:'hello'}};assert.equal((await report(app,a,job,'completed',payload,eventId)).status,200);const repeat=await report(app,a,job,'completed',payload,eventId);assert.equal(repeat.value.deduplicated,true);assert.equal((await report(app,a,job,'completed',{output:{echo:'changed'}},eventId)).status,409);const state=await bootstrap(app,bob);assert.equal(state.tasks.find(x=>x.id===job.task_id).status,'completed');assert.equal(state.conversations.find(c=>c.id===cid).messages.filter(m=>m.metadata.artifact_task_id===job.task_id).length,1);});
 await t.test('任务固定能力版本，新发布版本不改变旧任务契约',async()=>{await message(app,alice,cid,a.agent_id,'version-pinned');job=(await poll(app,a)).value.job;const next=manifest();next.version='2.0.0';next.capabilities[0].output_schema={type:'object',properties:{count:{type:'integer'}},required:['count'],additionalProperties:false};const published=await request(app,`/api/agents/${a.agent_id}/versions`,{method:'POST',cookie:alice.cookie,body:{manifest:next}});assert.equal(published.status,200);assert.equal(job.agent_version,'1.0.0');assert.equal((await report(app,a,job,'completed',{output:{echo:'old contract'}})).status,200);assert.equal((await request(app,`/api/agents/${a.agent_id}/versions`,{method:'POST',cookie:alice.cookie,body:{manifest:next}})).status,409);});
 await t.test('取消后旧租约不能再提交状态',async()=>{await message(app,alice,cid,a.agent_id,'cancel-case');job=(await poll(app,a)).value.job;assert.equal((await request(app,`/api/tasks/${job.task_id}/control`,{method:'POST',cookie:alice.cookie,body:{action:'cancel'}})).status,200);assert.equal((await report(app,a,job,'completed',{output:{count:1}})).status,409);});
 await t.test('等待步骤只允许指定群成员补充，随后同一任务恢复',async()=>{const waiting=await addAgent(app,alice,cid,manifest('example.wait'));await message(app,alice,cid,waiting.agent_id,'waiting');const before=(await poll(app,waiting)).value.job;await report(app,waiting,before,'checkpoint',{stage:'waiting'});assert.equal((await report(app,waiting,before,'waiting_input',{message:'请另一位成员确认',assigned_to:[bob.user.id],schema:{type:'object',properties:{approved:{type:'boolean'}},required:['approved'],additionalProperties:false}})).status,200);assert.equal((await request(app,`/api/tasks/${before.task_id}/signals`,{method:'POST',cookie:alice.cookie,body:{signal_id:'wrong-user',payload:{approved:true}}})).status,403);assert.equal((await request(app,`/api/tasks/${before.task_id}/signals`,{method:'POST',cookie:bob.cookie,body:{signal_id:'right-user',payload:{approved:true}}})).status,200);const resumed=(await poll(app,waiting)).value.job;assert.equal(resumed.task_id,before.task_id);assert.deepEqual(resumed.checkpoint,{stage:'waiting'});assert.deepEqual(resumed.signals[0].payload,{approved:true});await report(app,waiting,resumed,'completed',{output:{echo:'approved'}});});
 await t.test('撤销共享后，已排队的越权任务不会被领取',async()=>{const shared=await addAgent(app,alice,cid,manifest('example.revoked'));await message(app,bob,cid,shared.agent_id,'before-revocation');await request(app,`/api/agents/${shared.agent_id}/sharing`,{method:'POST',cookie:alice.cookie,body:{scope:'private',groups:[]}});assert.equal((await poll(app,shared)).value.job,null);assert.equal((await message(app,bob,cid,shared.agent_id,'after-revocation')).status,404);});
 await t.test('SSE 将新消息变化发送给另一位成员',async()=>{const cursor=(await bootstrap(app,bob)).cursor,controller=new AbortController();const stream=await fetch(app.url+`/api/events?workspace_id=${alice.wid}&cursor=${cursor}`,{headers:{cookie:bob.cookie},signal:controller.signal});assert.equal(stream.headers.get('content-type'),'text/event-stream');const reader=stream.body.getReader();await reader.read();await message(app,alice,cid,null,'stream-message','SSE 同步');let content='';const deadline=Date.now()+5000;while(Date.now()<deadline&&!content.includes('message.created')){const {value,done}=await reader.read();if(done)break;content+=new TextDecoder().decode(value);}controller.abort();assert.match(content,/message.created/);});
});

test('第三种业务 Agent 使用 SDK 接入，平台核心文件不变',async t=>{const before=createHash('sha256').update(await fs.readFile(new URL('../core/platform.mjs',import.meta.url))).digest('hex');const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());const user=await register(app,'sdk-user'),state=await bootstrap(app,user),cid=state.conversations[0].id;const m={schema_version:'1.0',agent_key:'business.temperature',name:'温度换算 Agent',version:'1.0.0',metadata:{category:'device'},capabilities:[{id:'temperature.convert',name:'温度换算',effect:'read',input_schema:{type:'object',properties:{celsius:{type:'number'}},required:['celsius'],additionalProperties:false},output_schema:{type:'object',properties:{fahrenheit:{type:'number'}},required:['fahrenheit'],additionalProperties:false}}]};const a=await addAgent(app,user,cid,m);const sent=await request(app,`/api/conversations/${cid}/messages`,{method:'POST',cookie:user.cookie,body:{text:'@温度换算 Agent 转换温度',client_id:'temperature',calls:[{agent_id:a.agent_id,capability_id:'temperature.convert',input:{celsius:20}}]}});assert.equal(sent.status,201);const client=new AgentClient({platformUrl:app.url,agentToken:a.token});const job=await client.poll();await client.execute(job,{'temperature.convert':async({celsius},ctx)=>{await ctx.progress({percent:50,message:'正在换算温度'});return {fahrenheit:celsius*9/5+32};}});const result=(await bootstrap(app,user)).tasks.find(t=>t.id===job.task_id);assert.equal(result.status,'completed');assert.deepEqual(result.output,{fahrenheit:68});const after=createHash('sha256').update(await fs.readFile(new URL('../core/platform.mjs',import.meta.url))).digest('hex');assert.equal(after,before);});

test('租约过期：读取任务可恢复，外部写入停在结果待核对',async t=>{const app=await startServer({port:0,databasePath:':memory:',references:false,leaseMs:200});t.after(()=>app.close());const user=await register(app,'lease-user'),cid=(await bootstrap(app,user)).conversations[0].id;const read=await addAgent(app,user,cid,manifest('read.expiry'));await message(app,user,cid,read.agent_id,'read-expiry');const first=(await poll(app,read)).value.job;await new Promise(r=>setTimeout(r,260));const next=(await poll(app,read)).value.job;assert.equal(next.task_id,first.task_id);assert.equal(next.attempt,2);assert.equal((await report(app,read,first,'progress',{percent:99})).status,409);await report(app,read,next,'completed',{output:{echo:'done'}});const write=await addAgent(app,user,cid,manifest('write.expiry','external_write'));await message(app,user,cid,write.agent_id,'write-expiry');const pending=(await poll(app,write)).value.job;await new Promise(r=>setTimeout(r,260));assert.equal((await poll(app,write)).value.job,null);const stopped=(await bootstrap(app,user)).tasks.find(t=>t.id===pending.task_id);assert.equal(stopped.status,'waiting_external');assert.equal(stopped.effect_status,'unknown');assert.equal((await request(app,`/api/tasks/${pending.task_id}/signals`,{method:'POST',cookie:user.cookie,body:{signal_id:'unsafe-retry',payload:{retry:true}}})).status,409);});

test('SQLite 重启后保留账号、消息、Agent 与任务',async()=>{const folder=await fs.mkdtemp(path.join(os.tmpdir(),'zhiwu-persistence-')),filename=path.join(folder,'workspace.sqlite');let app=await startServer({port:0,databasePath:filename,references:false});try{const user=await register(app,'persistent'),cid=(await bootstrap(app,user)).conversations[0].id,a=await addAgent(app,user,cid);await message(app,user,cid,a.agent_id,'persistent-message');await app.close();app=await startServer({port:0,databasePath:filename,references:false});const state=await bootstrap(app,user);assert.equal(state.conversations[0].messages.length,1);assert.equal(state.agents.length,1);assert.equal(state.tasks[0].status,'queued');}finally{await app.close();await fs.rm(folder,{recursive:true,force:true});}});

// A multi-step workflow can resume repeatedly; normal continuations do not use the lease failure budget.
test('多步等待可重复恢复，信号重试保持幂等',async t=>{const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());const user=await register(app,'multi-step'),cid=(await bootstrap(app,user)).conversations[0].id,a=await addAgent(app,user,cid,manifest('example.multistep'));await message(app,user,cid,a.agent_id,'multi-step');let job;for(let i=0;i<5;i++){job=(await poll(app,a)).value.job;assert.ok(job);assert.equal(job.attempt,i+1);assert.equal((await report(app,a,job,'waiting_input',{message:'step '+i})).status,200);const input={signal_id:'signal-'+i,payload:{step:i,decision:'继续收集信息'}};assert.equal((await request(app,`/api/tasks/${job.task_id}/signals`,{method:'POST',cookie:user.cookie,body:input})).status,200);assert.equal((await request(app,`/api/tasks/${job.task_id}/signals`,{method:'POST',cookie:user.cookie,body:input})).value.deduplicated,true);}job=(await poll(app,a)).value.job;assert.equal(job.signals.length,5);assert.equal((await report(app,a,job,'completed',{output:{echo:'done'}})).status,200);});

test('Node 身份边界与反向代理来源配置',async()=>{const prior=process.env.APP_ORIGIN;process.env.APP_ORIGIN='https://local-proxy.test';const app=await startServer({port:0,databasePath:':memory:',references:false});try{const direct=(route,options={})=>new Promise((resolve,reject)=>{const r=httpRequest(app.url+route,{method:options.method||'GET',headers:options.headers},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers}));});r.on('error',reject);r.end(options.body);});const base={'Host':'local-proxy.test','x-zhiwu-client':'web','Content-Type':'application/json'};const spoof=await direct('/api/bootstrap',{headers:{...base,'oai-authenticated-user-id':'spoofed-owner'}});assert.equal(spoof.status,401);const payload=JSON.stringify({name:'proxy-user',email:'proxy@example.test',password:'correct-horse-battery-staple'});const rejected=await direct('/api/auth/register',{method:'POST',headers:{...base,Origin:'https://another.test'},body:payload});assert.equal(rejected.status,403);const accepted=await direct('/api/auth/register',{method:'POST',headers:{...base,Origin:'https://local-proxy.test'},body:payload});assert.equal(accepted.status,200);assert.match(accepted.headers['set-cookie'][0],/; Secure/);}finally{await app.close();if(prior===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=prior;}});

test('频道对应独立网络，成员、群聊、Agent 与任务按网络隔离',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());
 const owner=await register(app,'network-owner'),outsider=await register(app,'network-outsider');
 const initial=await bootstrap(app,owner),oldCid=initial.conversations[0].id,oldAgent=await addAgent(app,owner,oldCid,manifest('network.echo'));
 await message(app,owner,oldCid,oldAgent.agent_id,'old-network-message','原网络的消息');
 assert.equal((await request(app,'/api/workspaces',{method:'POST',cookie:owner.cookie,body:{name:' '}})).status,400);
 const created=await request(app,'/api/workspaces',{method:'POST',cookie:owner.cookie,body:{name:'研发网络#012345'}});assert.equal(created.status,201);
 const network=created.value.workspace;assert.notEqual(network.id,owner.wid);assert.equal(network.owner_id,owner.user.id);
 const next=await bootstrap(app,{...owner,wid:network.id});assert.equal(next.role,'owner');assert.equal(next.users.length,1);assert.equal(next.agents.length,0);assert.equal(next.tasks.length,0);assert.equal(next.conversations.length,1);assert.equal(next.conversations[0].messages.length,0);
 const newCid=next.conversations[0].id;
 assert.equal((await request(app,`/api/conversations/${newCid}/members`,{method:'POST',cookie:owner.cookie,body:{members:[oldAgent.agent_id]}})).status,404);
 const newAgent=await addAgent(app,{...owner,wid:network.id},newCid,manifest('network.echo'));assert.notEqual(newAgent.agent_id,oldAgent.agent_id);
 await message(app,owner,newCid,newAgent.agent_id,'new-network-message','新网络的消息');
 const old=await bootstrap(app,owner);assert.equal(old.agents.length,1);assert.equal(old.tasks.length,1);assert.equal(old.conversations[0].messages[0].text,'原网络的消息');
 const current=await bootstrap(app,{...owner,wid:network.id});assert.equal(current.tasks.length,1);assert.equal(current.tasks[0].agent_id,newAgent.agent_id);
 const list=(await request(app,'/api/workspaces',{cookie:owner.cookie})).value.workspaces;assert.equal(list.length,2);assert.equal(list.find(w=>w.id===network.id).agent_count,1);assert.equal(list.find(w=>w.id===network.id).member_count,1);
 assert.equal((await request(app,'/api/bootstrap?workspace_id='+network.id,{cookie:outsider.cookie})).status,404);assert.ok(!(await request(app,'/api/workspaces',{cookie:outsider.cookie})).value.workspaces.some(w=>w.id===network.id));
 const invite=await request(app,'/api/invitations',{method:'POST',cookie:owner.cookie,body:{workspace_id:network.id}});assert.equal((await request(app,'/api/workspaces/join',{method:'POST',cookie:outsider.cookie,body:{code:invite.value.code}})).value.workspace_id,network.id);
 assert.equal((await bootstrap(app,{...outsider,wid:network.id})).conversations[0].messages[0].text,'新网络的消息');assert.equal((await request(app,'/api/bootstrap?workspace_id='+owner.wid,{cookie:outsider.cookie})).status,404);
});

test('注册时原子设置群聊共享，重新打开设置保留真实群聊选择',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());
 const owner=await register(app,'sharing-owner'),partner=await register(app,'sharing-partner');
 const invite=await request(app,'/api/invitations',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid}});
 partner.wid=(await request(app,'/api/workspaces/join',{method:'POST',cookie:partner.cookie,body:{code:invite.value.code}})).value.workspace_id;
 const makeGroup=async name=>(await request(app,'/api/conversations',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid,name,members:[partner.user.id]}})).value.id;
 const first=await makeGroup('共享群一'),second=await makeGroup('共享群二');
 const created=await request(app,'/api/agents',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid,manifest:manifest('sharing.form-agent'),scope:'groups',groups:[first,first]}});
 assert.equal(created.status,201,JSON.stringify(created.value));const aid=created.value.agent_id;
 assert.deepEqual((await request(app,`/api/agents/${aid}/sharing`,{cookie:owner.cookie})).value,{scope:'groups',groups:[first]});
 assert.equal((await request(app,`/api/agents/${aid}/sharing`,{cookie:partner.cookie})).status,403);
 const own=(await bootstrap(app,owner)).agents.find(a=>a.id===aid);assert.deepEqual(own.groups,[first]);
 const visible=(await bootstrap(app,partner)).agents.find(a=>a.id===aid);assert.ok(visible);assert.deepEqual(visible.groups,[first]);
 for(const cid of [first,second])assert.equal((await request(app,`/api/conversations/${cid}/members`,{method:'POST',cookie:owner.cookie,body:{members:[aid]}})).status,200);
 assert.equal((await message(app,partner,first,aid)).status,201);assert.equal((await message(app,partner,second,aid)).status,403);
 assert.equal((await request(app,`/api/agents/${aid}/sharing`,{method:'POST',cookie:owner.cookie,body:{scope:'groups',groups:[second]}})).status,200);
 assert.deepEqual((await request(app,`/api/agents/${aid}/sharing`,{cookie:owner.cookie})).value.groups,[second]);
 assert.equal((await message(app,partner,first,aid)).status,403);assert.equal((await message(app,partner,second,aid)).status,201);
 const hidden=(await request(app,'/api/conversations',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid,name:'owner only',members:[]}})).value.id;
 await request(app,`/api/agents/${aid}/sharing`,{method:'POST',cookie:owner.cookie,body:{scope:'groups',groups:[second,hidden]}});
 assert.deepEqual((await bootstrap(app,partner)).agents.find(a=>a.id===aid).groups,[second]);
 assert.equal((await bootstrap(app,owner)).agents.find(a=>a.id===aid).groups.length,2);
});

test('错误共享配置不留下半注册记录，也不能覆盖已有授权',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());const owner=await register(app,'sharing-atomic');
 const initial=await bootstrap(app,owner),cid=initial.conversations[0].id;
 const direct=(await request(app,'/api/conversations',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid,kind:'direct',name:'单聊',members:[]}})).value.id;
 for(const [index,groups]of [[],[direct],['missing'],{wrong:true}].entries()){
  const r=await request(app,'/api/agents',{method:'POST',cookie:owner.cookie,body:{workspace_id:owner.wid,manifest:manifest('sharing.invalid-'+index),scope:'groups',groups}});
  assert.ok([400,404].includes(r.status),JSON.stringify(r.value));
 }
 assert.equal((await bootstrap(app,owner)).agents.length,0);
 assert.equal((await app.db.prepare("SELECT COUNT(*) n FROM principals WHERE kind='agent'").first()).n,0);
 const a=await addAgent(app,owner,cid,manifest('sharing.valid'));
 assert.equal((await request(app,`/api/agents/${a.agent_id}/sharing`,{method:'POST',cookie:owner.cookie,body:{scope:'groups',groups:[direct]}})).status,400);
 assert.deepEqual((await request(app,`/api/agents/${a.agent_id}/sharing`,{cookie:owner.cookie})).value,{scope:'team',groups:[]});
});

test('表单定义的能力可直接由独立 SDK 执行并回传结果',async t=>{
 const {newAgentDraft,buildAgentManifest}=await import('../web/agent-form.js');
 const draft=newAgentDraft();draft.name='Form SDK Agent';draft.key='form.sdk-agent';draft.capabilities[0].name='整理事项';
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());const user=await register(app,'form-sdk'),cid=(await bootstrap(app,user)).conversations[0].id;
 const registered=await request(app,'/api/agents',{method:'POST',cookie:user.cookie,body:{workspace_id:user.wid,manifest:buildAgentManifest(draft),scope:'groups',groups:[cid]}});assert.equal(registered.status,201);
 await request(app,`/api/conversations/${cid}/members`,{method:'POST',cookie:user.cookie,body:{members:[registered.value.agent_id]}});
 const client=new AgentClient({platformUrl:app.url,agentToken:registered.value.token});
 const sent=await request(app,`/api/conversations/${cid}/messages`,{method:'POST',cookie:user.cookie,body:{text:'@Form SDK Agent 第一项\n第二项',client_id:crypto.randomUUID(),calls:[{agent_id:registered.value.agent_id,capability_id:'capability.1',input:{text:'第一项\n第二项'}}]}});assert.equal(sent.status,201);
 const job=await client.poll();assert.ok(job);
 await client.execute(job,{'capability.1':async(input,ctx)=>{await ctx.progress({percent:60,message:'整理中'});return {content:input.text.split('\n').map((item,index)=>`${index+1}. ${item}`).join('\n')};}});
 const state=await bootstrap(app,user),task=state.tasks.find(t=>t.id===sent.value.task_ids[0]);assert.equal(task.status,'completed');assert.equal(task.output.content,'1. 第一项\n2. 第二项');assert.ok(state.conversations[0].messages.some(m=>m.metadata.artifact_task_id===task.id));assert.equal(state.agents.find(a=>a.id===registered.value.agent_id).last_seen_at>0,true);
});

test('频道名称可重复，六位编号全局唯一，邀请须与编号一致',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});
 t.after(()=>app.close());
 const owner=await register(app,'tag-owner'),guest=await register(app,'tag-guest');
 const post=(user,route,body)=>request(app,route,{cookie:user.cookie,method:'POST',body});
 const create=name=>post(owner,'/api/workspaces',{name});
 for(const label of ['研发组','研发组#12345','研发组#1234567','研发组#１２３４５６','#105218']){
  assert.equal((await create(label)).status,400,label);
 }
 const [a,b]=await Promise.all(['研发组#035218','研发组#931457'].map(create));
 assert.equal(a.status,201);assert.equal(b.status,201);
 assert.equal(a.value.workspace.name,'研发组');assert.equal(a.value.workspace.channel_tag,'#035218');
 assert.notEqual(a.value.workspace.id,b.value.workspace.id);
 const clash=await Promise.all(['甲组#777777','乙组#777777'].map(create));
 assert.deepEqual(clash.map(x=>x.status).sort(),[201,409]);
 assert.equal(clash.find(x=>x.status===409).value.error.code,'CHANNEL_TAG_TAKEN');
 const list=(await request(app,'/api/workspaces',{cookie:owner.cookie})).value.workspaces;
 assert.deepEqual(list.filter(w=>w.name==='研发组').map(w=>w.channel_tag).sort(),['#035218','#931457']);
 assert.match(list.find(w=>w.id===owner.wid).channel_tag,/^#[0-9]{6}$/);
 const invite=(await post(owner,'/api/invitations',{workspace_id:a.value.workspace.id,max_uses:1})).value;
 const [tag,oldCode]=invite.code.split(' ');
 assert.equal(tag,'#035218');assert.match(oldCode,/^zw_invite_/);
 const join=code=>post(guest,'/api/workspaces/join',{code});
 assert.equal((await join(oldCode)).value.error.code,'CHANNEL_TAG_REQUIRED');
 assert.equal((await join('#931457 '+oldCode)).value.error.code,'CHANNEL_TAG_MISMATCH');
 assert.equal((await join('#035218')).status,400);
 assert.equal((await request(app,'/api/bootstrap?workspace_id='+a.value.workspace.id,{cookie:guest.cookie})).status,404);
 const accepted=await join(tag+' '+oldCode);
 assert.equal(accepted.status,200);assert.equal(accepted.value.workspace_id,a.value.workspace.id);
 assert.equal((await request(app,'/api/bootstrap?workspace_id='+b.value.workspace.id,{cookie:guest.cookie})).status,404);
});

test('旧同名频道按稳定顺序补号，保留主键和私人空间',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {channelLabel}=await import('../web/channel-label.js');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec("CREATE TABLE workspaces(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at INTEGER NOT NULL)");
  const insert=db.prepare('INSERT INTO workspaces VALUES(?,?,?)');
  insert.run('ws_b','实验室',1);insert.run('ws_a','实验室',1);insert.run('ps_owner','我的空间',0);
  db.exec(await fs.readFile(new URL('../drizzle/0013_channel_tag.sql',import.meta.url),'utf8'));
  const all=db.prepare('SELECT * FROM workspaces ORDER BY id').all();
  assert.deepEqual(all.map(w=>[w.id,channelLabel(w)]),[['ps_owner','我的空间'],['ws_a','实验室#000001'],['ws_b','实验室#000002']]);
  assert.throws(()=>db.exec("UPDATE workspaces SET channel_tag='#000003' WHERE id='ws_a'"),/IMMUTABLE_CHANNEL_TAG/);
  assert.throws(()=>db.exec("INSERT INTO workspaces VALUES('ws_c','新组',2,NULL)"),/INVALID_CHANNEL_TAG/);
 }finally{db.close();}
});
