import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
import {createStewardService} from '../extensions/steward/agent.mjs';
import {createStewardContext} from '../extensions/steward/context.mjs';
import {isCollaborationRequest,validateCollaborationPlan} from '../extensions/steward/collaborate.mjs';

const manifest=JSON.parse(await readFile(new URL('../examples/system-steward.manifest.json',import.meta.url),'utf8'));
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'steward-actions-')),databasePath=join(root,'db.sqlite'),app=await startServer({port:0,databasePath,references:false});let context,cookie='';
 t.after(async()=>{context?.close();await app.close();await rm(root,{recursive:true,force:true});});
 async function api(path,body){const response=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value;}
 const reg=await api('/api/auth/register',{name:'协作测试',email:'steward-actions@example.test',password:'Actions-fixture-2026!'}),boot=await api('/api/bootstrap'),cid=boot.conversations[0].id,agent=await api('/api/agents',{workspace_id:reg.workspace_id,manifest,scope:'team'});await api('/api/conversations/'+cid+'/members',{members:[agent.agent_id]});
 const children=[];
 for(const [key,name,capability]of [['statistics','文字统计助手','text.statistics'],['outline','清单整理助手','text.outline']]){const m={schema_version:'1.0',agent_key:'fixture.'+key,name,version:'1.0.0',metadata:{category:'business'},capabilities:[{id:capability,name:key,effect:'read',input_schema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false},output_schema:{type:'object'}}]};const registered=await api('/api/agents',{workspace_id:reg.workspace_id,manifest:m,scope:'team'});children.push({capability,client:new AgentClient({platformUrl:app.url,agentToken:registered.token})});}
 const client=new AgentClient({platformUrl:app.url,agentToken:agent.token});context=createStewardContext({databasePath,workspaceId:reg.workspace_id,agentId:agent.agent_id,platformUrl:app.url});
 const send=async(text,capability='steward.assist')=>{const sent=await api('/api/conversations/'+cid+'/messages',{client_id:crypto.randomUUID(),text,calls:[{agent_id:agent.agent_id,capability_id:capability,input:{text}}]});const job=await client.poll();assert.equal(job.task_id,sent.task_ids[0]);return job;};
 return {app,api,cid,agent,client,context,send,children};
}
function planFrom(catalog){
 const stats=catalog.agents.find(a=>a.capabilities.some(c=>c.id==='text.statistics')),outline=catalog.agents.find(a=>a.capabilities.some(c=>c.id==='text.outline'));
 return {intent:'execute',reply:'将创建协作群、邀请两个 Agent，并分派任务。',missing:[],steps:[{key:'new_group',action:'conversation.create',group_ref:'',name:'自动协作测试群',agent_ids:[],calls:[]},{key:'invite',action:'conversation.invite_agents',group_ref:'new:new_group',name:'',agent_ids:[stats.id,outline.id],calls:[]},{key:'dispatch',action:'task.dispatch',group_ref:'new:new_group',name:'',agent_ids:[],calls:[{agent_id:stats.id,capability_id:'text.statistics',input_json:JSON.stringify({text:'真实协作测试'})},{agent_id:outline.id,capability_id:'text.outline',input_json:JSON.stringify({text:'登记设备\n安排巡检\n检查结果'})}]}]};
}
test('自然语言明确执行与问法、否定要求区分；伪造 ID 或不完整参数不进入执行',()=>{
 for(const text of ['帮我创建一个群并邀请 Agent','新建群聊并分派任务','请将任务交给文字统计助手','邀请两个 Agent 并分别分派统计和整理任务'])assert.equal(isCollaborationRequest(text),true,text);
 for(const text of ['如何创建群聊？','请告诉我怎么邀请 Agent','不要创建群，只给我方案','你好'])assert.equal(isCollaborationRequest(text),false,text);
 const catalog={agents:[],conversations:[],current_conversation_id:'current',current_conversation_kind:'group'};
 assert.throws(()=>validateCollaborationPlan({intent:'execute',reply:'',missing:[],steps:[{key:'x',action:'conversation.invite_agents',group_ref:'hidden',name:'',agent_ids:['invented'],calls:[]}]},catalog),/目标群/);
});
test('系统管家完整执行：模型计划→真实建群→邀请→分派→等待→恢复→回群结果',async t=>{
 const f=await fixture(t);let plans=0;const model={respond:async({facts,planningSchema})=>{plans++;assert.ok(planningSchema);return {content:JSON.stringify(planFrom(facts.collaborationCatalog)),model:'fixture-planner'};}};
 const service=createStewardService({context:f.context,model,client:f.client}),job=await f.send('帮我新建自动协作测试群，邀请文字统计助手和清单整理助手，并分别分派统计和整理任务。');
 await f.client.execute(job,service.handlers);
 let parent=await f.api('/api/tasks/'+job.task_id);assert.equal(parent.status,'waiting_external',parent.error||JSON.stringify(parent.output));assert.equal(JSON.parse(f.app.db.sqlite.prepare('SELECT checkpoint FROM tasks WHERE id=?').get(job.task_id).checkpoint).steward_collaboration.phase,'watch');
 for(const child of f.children){const work=await child.client.poll();assert.ok(work);await child.client.execute(work,{[child.capability]:async(input,ctx)=>{await ctx.progress({percent:70,message:'执行中'});return {message:input.text,content:input.text};}});}
 let resumed;for(let i=0;i<30;i++){resumed=await f.client.poll();if(resumed)break;await new Promise(r=>setTimeout(r,80));}
 assert.equal(resumed.task_id,job.task_id);await f.client.execute(resumed,service.handlers);parent=await f.api('/api/tasks/'+job.task_id);
 assert.equal(parent.status,'completed');assert.equal(plans,1);assert.equal(parent.output.source,'execution');assert.equal(parent.output.collaboration.children.length,2);assert.ok(parent.output.collaboration.children.every(c=>c.status==='completed'&&c.result_returned_to_group));
 const boot=await f.api('/api/bootstrap'),group=boot.conversations.find(c=>c.name==='自动协作测试群');assert.ok(group);assert.equal(group.members.length,4);assert.ok(group.messages.filter(m=>m.kind==='task_output').length>=2);assert.ok(boot.conversations.find(c=>c.id===f.cid).messages.some(m=>m.metadata.artifact_task_id===parent.id));
});
test('信息不足可原地补充后继续；问法和否定要求不会偷偷创建群聊',async t=>{
 const f=await fixture(t);let calls=0;
 const model={respond:async({planningSchema,facts})=>{calls++;return planningSchema?{content:JSON.stringify(calls===1?{intent:'clarify',reply:'请补充群名称和任务输入。',missing:['群名'],steps:[]}:planFrom(facts.collaborationCatalog)),model:'fixture'}:{content:'可以在会话页创建群聊。',model:'fixture'};}};
 const service=createStewardService({context:f.context,model,client:f.client}),first=await f.send('帮我建一个群并分派任务');await f.client.execute(first,service.handlers);let parent=await f.api('/api/tasks/'+first.task_id);assert.equal(parent.status,'waiting_input');assert.equal((await f.api('/api/bootstrap')).conversations.length,1);
 await f.api('/api/tasks/'+first.task_id+'/signals',{signal_id:'details',payload:{text:'群名自动协作测试群，邀请文字统计助手和清单整理助手，分别统计测试文本和整理三项工作。'}});const resumed=await f.client.poll();await f.client.execute(resumed,service.handlers);assert.equal((await f.api('/api/bootstrap')).conversations.length,2);
 // A different, informational request does not even enter the planner.
 const next=await f.send('如何创建群聊？');await f.client.execute(next,service.handlers);assert.equal((await f.api('/api/bootstrap')).conversations.length,2);assert.equal((await f.api('/api/tasks/'+next.task_id)).output.source,'model');
});
test('模型规划指令不能把否定要求升级为执行授权',async t=>{
 const f=await fixture(t),model={respond:async({facts})=>({content:JSON.stringify(planFrom(facts.collaborationCatalog)),model:'fixture'})},service=createStewardService({context:f.context,model,client:f.client});
 const job=await f.send('不要创建群，只解释如何操作','steward.collaborate');await f.client.execute(job,service.handlers);assert.equal((await f.api('/api/tasks/'+job.task_id)).status,'failed');assert.equal((await f.api('/api/bootstrap')).conversations.length,1);
});
