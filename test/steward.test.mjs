import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
import {normalizeManifest} from '../core/contracts.mjs';
import {createStewardContext} from '../extensions/steward/context.mjs';
import {createStewardService} from '../extensions/steward/agent.mjs';
import {createStewardModel,redactSecrets} from '../extensions/steward/responses.mjs';
import {loadStewardConfig} from '../extensions/steward/config.mjs';

const manifest=JSON.parse(await readFile(new URL('../examples/system-steward.manifest.json',import.meta.url),'utf8'));
const reply=content=>({status:'completed',model:'fixture-model',output:[{type:'message',content:[{type:'output_text',text:content}]}]});
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'zhiwu-steward-')),databasePath=join(root,'platform.sqlite'),app=await startServer({port:0,databasePath,references:false}),contexts=[];
 t.after(async()=>{for(const context of contexts)context.close();await app.close();await rm(root,{recursive:true,force:true});});
 async function account(name){let cookie='';const api=async(path,body)=>{const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value;};const registration=await api('/api/auth/register',{name,email:name+'@example.test',password:'Fixture-steward-password-2026!'});const boot=await api('/api/bootstrap');return {api,id:boot.user.id,wid:registration.workspace_id,cid:boot.conversations[0].id};}
 const owner=await account('steward-owner'),registered=await owner.api('/api/agents',{workspace_id:owner.wid,manifest,scope:'team'});
 await owner.api('/api/conversations/'+owner.cid+'/members',{members:[registered.agent_id]});
 const client=new AgentClient({platformUrl:app.url,agentToken:registered.token});
 const context=createStewardContext({databasePath,workspaceId:owner.wid,agentId:registered.agent_id,platformUrl:app.url});contexts.push(context);
 const send=async(capability,input,by=owner,cid=owner.cid)=>{const sent=await by.api('/api/conversations/'+cid+'/messages',{client_id:crypto.randomUUID(),text:input.text||'状态巡检',calls:[{agent_id:registered.agent_id,capability_id:capability,input}]});const job=await client.poll();assert.equal(job.task_id,sent.task_ids[0]);return job;};
 return {root,app,owner,registered,client,context,send,account};
}

test('系统管家按能力声明协作操作；共享模型配置仅贡献 MODEL 值，不覆盖 Agent 凭证',async t=>{
 assert.ok(normalizeManifest(manifest).capabilities.filter(c=>['steward.status','steward.guide'].includes(c.id)).every(c=>c.effect==='read'));assert.deepEqual(manifest.capabilities[0].platform_actions,['conversation.create','conversation.invite_agents','task.dispatch']);
 const dir=await mkdtemp(join(tmpdir(),'steward-env-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'model.env');
 await writeFile(file,'MODEL_BASE_URL=http://127.0.0.1:8444/v1\nMODEL_NAME=fixture\nMODEL_API_KEY=fixture-key\nZW_AGENT_TOKEN_FILE=unrelated-printer-token\n');
 const c=await loadStewardConfig({STEWARD_MODEL_CONFIG:file});assert.equal(c.model.apiKey,'fixture-key');assert.equal(c.tokenFile,'.data/steward-agent.token');assert.equal(c.model.model,'fixture');
 await assert.rejects(()=>loadStewardConfig({MODEL_BASE_URL:'http://localhost/v1',MODEL_NAME:'fixture',MODEL_WIRE_API:'chat'}),/Responses/);
});
test('Responses 请求使用指定认证头、store false，无执行工具；输入输出隐藏明显凭证',async()=>{
 let payload;const secret='sk-abcdefghijklmnopqrstuvwx';
 const model=createStewardModel({baseUrl:'http://127.0.0.1:8444/v1',model:'fixture',apiKey:'header-key-only',actorAuthorization:'fixture-actor',fetcher:async(url,init)=>{assert.equal(url,'http://127.0.0.1:8444/v1/responses');assert.equal(init.headers.authorization,'Bearer header-key-only');assert.equal(init.headers['x-openai-actor-authorization'],'fixture-actor');payload=JSON.parse(init.body);return Response.json(reply('回答中也隐藏 '+secret));}});
 const answer=await model.respond({text:'API_KEY='+secret,history:[{role:'assistant',content:'Bearer some-existing-token'}],facts:{conversation:secret},guide:'guide'});
 assert.equal(payload.store,false);assert.equal(payload.tools,undefined);assert.ok(Array.isArray(payload.input));assert.ok(!JSON.stringify(payload).includes(secret));assert.ok(!JSON.stringify(payload).includes('header-key-only'));assert.ok(!answer.content.includes(secret));assert.ok(!redactSecrets('password=abc123').includes('abc123'));
});
test('兼容 Responses SSE，完成事件前断流不得当成成功；模型工具调用不会执行',async()=>{
 const response={...reply('完整回答'),output_text:'完整回答'};
 const bytes=new TextEncoder().encode('event: response.output_text.delta\r\ndata: '+JSON.stringify({type:'response.output_text.delta',delta:'完整回答'})+'\r\n\r\nevent: response.completed\r\ndata: '+JSON.stringify({type:'response.completed',response})+'\r\n\r\n');
 const model=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',stream:true,fetcher:async()=>new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,70));c.enqueue(bytes.slice(70));c.close();}}),{headers:{'content-type':'text/event-stream'}})});
 assert.equal((await model.respond({text:'你好',facts:{},guide:''})).content,'完整回答');
 const partial=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>new Response('data: {"type":"response.output_text.delta","delta":"partial"}\n\n',{headers:{'content-type':'text/event-stream'}})});
 await assert.rejects(()=>partial.respond({text:'test'}),{code:'MODEL_RESPONSE_INCOMPLETE'});
 const tool=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>Response.json({status:'completed',output:[{type:'function_call',name:'run_shell',arguments:'dangerous'}]})});
 await assert.rejects(()=>tool.respond({text:'test'}),{code:'MODEL_RESPONSE_INVALID'});
});
test('限流冷却、异常结构和取消可安全重试；错误不回显服务端凭证',async()=>{
 let count=0;const secret='sk-abcdefghijklmnopqrstuvwx';
 const model=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>{count++;return Response.json({error:{message:secret}},{status:429,headers:{'retry-after':'120'}});}});
 await assert.rejects(()=>model.respond({text:'你好'}),e=>e.code==='MODEL_HTTP_429'&&!e.message.includes(secret)&&e.retryAt>Date.now());
 await assert.rejects(()=>model.respond({text:'重试'}),{code:'MODEL_HTTP_429'});assert.equal(count,1);
 const controller=new AbortController();controller.abort();await assert.rejects(()=>model.respond({text:'取消'},controller.signal),{code:'CANCELED'});
 const malformed=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>new Response('not json')});await assert.rejects(()=>malformed.respond({text:'test'}),{code:'MODEL_RESPONSE_INVALID'});
});
test('群聊上下文不读取其他群聊、私有 Agent 或私有资源；授权撤销后拒绝读取',async t=>{
 const f=await fixture(t),other=await f.account('steward-member'),invite=await f.owner.api('/api/invitations',{workspace_id:f.owner.wid});await other.api('/api/workspaces/join',{code:invite.code});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[other.id]});
 const privateManifest={...manifest,agent_key:'fixture.private-helper',name:'private-helper-marker'};
 const hidden=await f.owner.api('/api/agents',{workspace_id:f.owner.wid,manifest:privateManifest,scope:'private'});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[hidden.agent_id]});
 await f.owner.api('/api/resources',{workspace_id:f.owner.wid,name:'private-resource-marker',scope:'private'});
 const hiddenChat=await f.owner.api('/api/conversations',{workspace_id:f.owner.wid,name:'private-chat-marker',members:[hidden.agent_id]});await f.owner.api('/api/conversations/'+hiddenChat.id+'/messages',{client_id:'hidden-task',text:'hidden-content-marker',calls:[{agent_id:hidden.agent_id,capability_id:'steward.assist',input:{text:'hidden-content-marker'}}]});
 const job=await f.send('steward.status',{}),current=await f.context.collect(job),encoded=JSON.stringify(current);
 assert.equal(current.facts.scope,'current_conversation');assert.equal(current.facts.humanMembers,2);assert.deepEqual(current.facts.taskCounts,{running:1});assert.ok(!encoded.includes('private-helper-marker'));assert.ok(!encoded.includes('private-resource-marker'));assert.ok(!encoded.includes('private-chat-marker'));assert.ok(!encoded.includes('hidden-content-marker'));
 await assert.rejects(()=>f.context.collect({...job,conversation_id:hiddenChat.id}),/授权/);
 f.app.db.sqlite.prepare('DELETE FROM conversation_members WHERE conversation_id=? AND principal_id=?').run(f.owner.cid,f.owner.id);await assert.rejects(()=>f.context.collect(job),/授权/);
});
test('通过真实 HTTP 平台和 SDK 领取任务，返回完整模型回复、状态和使用指南',async t=>{
 const f=await fixture(t);let modelCalls=0;const model=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>{modelCalls++;return Response.json(reply('这是测试模型完整回答，随后可在任务中心查看结果。'));}}),service=createStewardService({context:f.context,model});
 for(const [cap,input]of [['steward.assist',{text:'怎么让 Agent 协作？'}],['steward.status',{}],['steward.guide',{text:'如何共享 Agent？'}]]){
  const job=await f.send(cap,input);await f.client.execute(job,service.handlers);const task=await f.owner.api('/api/tasks/'+job.task_id);assert.equal(task.status,'completed');assert.equal(task.output.message,task.output.content);assert.equal(task.output.model_used,cap==='steward.assist');assert.ok(task.events.some(e=>e.type==='progress'));
  const boot=await f.owner.api('/api/bootstrap');assert.ok(boot.conversations[0].messages.some(m=>m.metadata.artifact_task_id===task.id&&m.text===task.output.content));
 }
 assert.equal(modelCalls,1);
});
test('连续追问只带当前用户在当前群对系统管家的历史；不混入其他人的问答',async t=>{
 const f=await fixture(t),other=await f.account('steward-other'),invite=await f.owner.api('/api/invitations',{workspace_id:f.owner.wid});await other.api('/api/workspaces/join',{code:invite.code});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[other.id]});
 const service=createStewardService({context:f.context,model:{respond:async({text})=>({content:text+' 的回答',model:'fixture'})}});
 const first=await f.send('steward.assist',{text:'owner-history-marker'});await f.client.execute(first,service.handlers);
 const second=await f.send('steward.assist',{text:'other-history-marker'},other);await f.client.execute(second,service.handlers);
 const current=await f.send('steward.assist',{text:'继续'}),snapshot=await f.context.collect(current),history=JSON.stringify(snapshot.history);
 assert.ok(history.includes('owner-history-marker'));assert.ok(!history.includes('other-history-marker'));assert.ok(!JSON.stringify(snapshot.facts).includes('owner-history-marker'));
});
test('真实任务中的模型 429 回传失败状态，未伪造回答；巡检仍可执行',async t=>{
 const f=await fixture(t),model=createStewardModel({baseUrl:'http://localhost/v1',model:'fixture',fetcher:async()=>Response.json({error:{message:'limited'}},{status:429})}),service=createStewardService({context:f.context,model});
 const job=await f.send('steward.assist',{text:'你好'});await f.client.execute(job,service.handlers);const failed=await f.owner.api('/api/tasks/'+job.task_id);assert.equal(failed.status,'failed');assert.ok(failed.events.some(e=>e.type==='failed'&&e.payload.message.includes('HTTP 429')));
 const status=await f.send('steward.status',{});await f.client.execute(status,service.handlers);assert.equal((await f.owner.api('/api/tasks/'+status.task_id)).status,'completed');
});
test('大量 Agent 的巡检结果保持在平台回调大小限制内，并明确展示范围',async()=>{
 const facts={checkedAt:new Date().toISOString(),scope:'current_conversation',workspace:'workspace',conversation:'group',humanMembers:2,platform:{reachable:true,version:'fixture'},taskCounts:{running:1},agents:Array.from({length:30},()=>({name:'名'.repeat(32),description:'说'.repeat(300),connected:true,enabled:true,capabilities:Array.from({length:12},()=>({name:'能'.repeat(80)}))})),resources:Array.from({length:20},()=>({name:'源'.repeat(80),status:'available',fresh:true}))};
 const service=createStewardService({context:{collect:async()=>({facts,history:[]})},model:{respond:async()=>{throw new Error('巡检不应调用模型');}}});
 const result=await service.handlers['steward.status']({},{progress:async()=>{}},{});
 assert.ok(Buffer.byteLength(JSON.stringify({output:result}))<128*1024);assert.ok(result.message.length<=12000);assert.match(result.content,/最多列出 30 个/);assert.match(result.content,/已显示摘要/);assert.equal(result.facts.listedAgentCount,30);assert.equal(result.facts.agents,undefined);
});
