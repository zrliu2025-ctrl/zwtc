import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/node.mjs';
import {AgentClient,AgentApiError} from '../sdk/agent.mjs';
import {normalizeManifest} from '../core/contracts.mjs';

const actions=['conversation.create','conversation.invite_agents','task.dispatch'];
function manifest(name,{delegates=false,effect='read'}={}){return {schema_version:'1.0',agent_key:'fixture.'+name,name,version:'1.0.0',metadata:{category:'personal'},capabilities:[{id:'fixture.work',name:'工作',effect,...(delegates?{platform_actions:actions}:{}),input_schema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false},output_schema:{type:'object'}}]};}
async function fixture(t){
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());
 async function account(name){let cookie='';const api=async(path,body)=>{const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value;};const reg=await api('/api/auth/register',{name,email:name+'@example.test',password:'Collaboration-fixture-2026!'}),boot=await api('/api/bootstrap');return {api,wid:reg.workspace_id,id:boot.user.id,cid:boot.conversations[0].id};}
 const owner=await account('collaboration-owner');
 async function register(name,options={},by=owner){const registered=await by.api('/api/agents',{workspace_id:by.wid,manifest:manifest(name,options),scope:'team'});return {...registered,client:new AgentClient({platformUrl:app.url,agentToken:registered.token})};}
 const delegate=await register('delegate',{delegates:true,effect:'artifact_write'}),child=await register('child');await owner.api('/api/conversations/'+owner.cid+'/members',{members:[delegate.agent_id]});
 async function job(by=owner){await by.api('/api/conversations/'+owner.cid+'/messages',{client_id:crypto.randomUUID(),text:'创建协作群并分派任务',calls:[{agent_id:delegate.agent_id,capability_id:'fixture.work',input:{text:'创建协作群并分派任务'}}]});return delegate.client.poll();}
 const op=(j,key,operation)=>delegate.client.request('/api/agent/collaboration/action',{task_id:j.task_id,lease_token:j.lease_token,action_key:key,operation});
 return {app,owner,delegate,child,account,register,job,op};
}
test('只有声明平台操作的写入能力可使用授权通道；租约和发起人资格实时校验',async t=>{
 assert.throws(()=>normalizeManifest(manifest('invalid',{delegates:true})),/写入类型/);
 const f=await fixture(t),job=await f.job();
 await assert.rejects(()=>f.op({...job,lease_token:'invalid'},'new',{type:'conversation.create',name:'bad',agent_ids:[]}),e=>e.code==='LEASE_LOST');
 const unprivileged=await f.register('readonly');await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[unprivileged.agent_id]});await f.owner.api('/api/conversations/'+f.owner.cid+'/messages',{client_id:'read-only',text:'hi',calls:[{agent_id:unprivileged.agent_id,input:{text:'hi'}}]});const readJob=await unprivileged.client.poll();await assert.rejects(()=>unprivileged.client.collaborationContext(readJob),e=>e.code==='PLATFORM_ACTION_DENIED');
 f.app.db.sqlite.prepare('DELETE FROM conversation_members WHERE conversation_id=? AND principal_id=?').run(f.owner.cid,f.owner.id);await assert.rejects(()=>f.op(job,'new',{type:'conversation.create',name:'bad',agent_ids:[]}),e=>e.status===404);
});
test('并发重试只创建一个群；冲突 payload、跨频道与人类邀请被拒绝',async t=>{
 const f=await fixture(t),job=await f.job(),request={type:'conversation.create',name:'自动协作',agent_ids:[]};
 const [a,b]=await Promise.all([f.delegate.client.collaborate(job,'create',request),f.delegate.client.collaborate(job,'create',request)]);assert.equal(a.conversation.id,b.conversation.id);assert.equal(f.app.db.sqlite.prepare("SELECT COUNT(*) n FROM conversations WHERE name='自动协作'").get().n,1);
 await assert.rejects(()=>f.op(job,'create',{...request,name:'另一个名字'}),e=>e.code==='ACTION_CONFLICT');
 const other=await f.account('isolated');await assert.rejects(()=>f.op(job,'cross',{type:'conversation.invite_agents',conversation_id:other.cid,agent_ids:[f.child.agent_id]}),e=>e.status===404);
 await assert.rejects(()=>f.op(job,'human',{type:'conversation.invite_agents',conversation_id:a.conversation.id,agent_ids:[f.owner.id]}),e=>e.code==='AGENT_NOT_FOUND');
 assert.equal(f.app.db.sqlite.prepare("SELECT COUNT(*) n FROM messages WHERE json_extract(metadata,'$.platform_action')='create'").get().n,1);
});
test('建群、邀请与分派产生真实子任务，等待期间可接其他任务，子任务完成后自动唤醒并回传结果',async t=>{
 const f=await fixture(t),job=await f.job();const group=await f.op(job,'create',{type:'conversation.create',name:'工作群',agent_ids:[]});
 await f.op(job,'invite',{type:'conversation.invite_agents',conversation_id:group.conversation.id,agent_ids:[f.child.agent_id]});
 const spec={type:'task.dispatch',conversation_id:group.conversation.id,text:'统计文本',calls:[{agent_id:f.child.agent_id,capability_id:'fixture.work',input:{text:'actual'}}]},sent=await f.op(job,'dispatch',spec),again=await f.op(job,'dispatch',spec);assert.deepEqual(sent.task_ids,again.task_ids);
 const stored=f.app.db.sqlite.prepare('SELECT requested_by FROM tasks WHERE id=?').get(sent.task_ids[0]);assert.equal(stored.requested_by,f.owner.id);
 await f.delegate.client.event(job,'checkpoint',{phase:'watch'});await f.delegate.client.event(job,'waiting_external',{message:'等待子任务'});
 const idle=await f.delegate.client.poll();assert.equal(idle,null);
 const child=await f.child.client.poll();assert.equal(child.context.parent_task_id,job.task_id);await f.child.client.execute(child,{'fixture.work':async(input,ctx)=>{await ctx.progress({percent:60,message:'实际执行中'});return {content:'actual result',message:'actual result'};}});
 const resumed=await f.delegate.client.poll();assert.equal(resumed.task_id,job.task_id);assert.equal(resumed.checkpoint.phase,'watch');const results=await f.delegate.client.collaborationResults(resumed);assert.equal(results.all_finished,true);assert.equal(results.children[0].status,'completed');assert.equal(results.children[0].result_returned_to_group,true);
 await f.delegate.client.execute(resumed,{'fixture.work':async()=>({message:'协作结果已回传',collaboration:results})});
 const task=await f.owner.api('/api/tasks/'+job.task_id);assert.equal(task.status,'completed');const boot=await f.owner.api('/api/bootstrap');const created=boot.conversations.find(c=>c.id===group.conversation.id);assert.ok(created.messages.some(m=>m.text==='actual result'));
});
test('分派参数和递归在入队前拒绝；外部写入子任务必须由发起人批准',async t=>{
 const f=await fixture(t),job=await f.job(),external=await f.register('external',{effect:'external_write'});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[f.child.agent_id,external.agent_id]});
 await assert.rejects(()=>f.op(job,'bad',{type:'task.dispatch',conversation_id:f.owner.cid,text:'bad',calls:[{agent_id:f.child.agent_id,capability_id:'fixture.work',input:{}}]}),e=>e.code==='SCHEMA_VALIDATION_FAILED');
 await assert.rejects(()=>f.op(job,'recursive',{type:'task.dispatch',conversation_id:f.owner.cid,text:'bad',calls:[{agent_id:f.delegate.agent_id,capability_id:'fixture.work',input:{text:'recursive'}}]}),e=>e.code==='COLLABORATION_RECURSION');
 const sent=await f.op(job,'external',{type:'task.dispatch',conversation_id:f.owner.cid,text:'需要审批',calls:[{agent_id:external.agent_id,capability_id:'fixture.work',input:{text:'external'}}]});const tid=sent.task_ids[0];assert.equal((await f.owner.api('/api/tasks/'+tid)).status,'waiting_approval');assert.equal(await external.client.poll(),null);
 const rejected=await fetch(f.app.url+'/api/tasks/'+tid+'/signals',{method:'POST',headers:{'content-type':'application/json','x-zhiwu-client':'web'},body:JSON.stringify({signal_id:'without-auth',payload:{approved:true}})});assert.equal(rejected.status,401);
 await f.owner.api('/api/tasks/'+tid+'/signals',{signal_id:'approve',payload:{approved:true}});assert.equal((await external.client.poll()).task_id,tid);
});
test('暂停或取消后禁止新操作；已接受步骤可由新租约恢复且不重复建群',async t=>{
 const f=await fixture(t),job=await f.job();const first=await f.op(job,'new',{type:'conversation.create',name:'恢复群',agent_ids:[]});await f.owner.api('/api/tasks/'+job.task_id+'/control',{action:'pause'});
 await assert.rejects(()=>f.op(job,'late',{type:'conversation.create',name:'不应创建',agent_ids:[]}),e=>e.code==='LEASE_LOST');await f.owner.api('/api/tasks/'+job.task_id+'/control',{action:'resume'});const resumed=await f.delegate.client.poll();const result=await f.op(resumed,'new',{type:'conversation.create',name:'恢复群',agent_ids:[]});assert.equal(result.conversation.id,first.conversation.id);assert.equal(result.deduplicated,true);assert.equal(f.app.db.sqlite.prepare("SELECT COUNT(*) n FROM conversations WHERE name='恢复群'").get().n,1);
});
test('崩溃发生在副作用与操作记录之间时，恢复仍不会重复创建群或子任务',async t=>{
 const f=await fixture(t),job=await f.job(),group=await f.op(job,'create',{type:'conversation.create',name:'崩溃恢复群',agent_ids:[f.child.agent_id]});
 const key='long-action-key-'.padEnd(64,'x'),op={type:'task.dispatch',conversation_id:group.conversation.id,text:'恢复测试',calls:[{agent_id:f.child.agent_id,capability_id:'fixture.work',input:{text:'restore'}}]},sent=await f.op(job,key,op);
 f.app.db.sqlite.prepare("UPDATE delegated_actions SET status='pending',result=NULL,processing_until=0 WHERE task_id=?").run(job.task_id);
 const restored=await f.op(job,'create',{type:'conversation.create',name:'崩溃恢复群',agent_ids:[f.child.agent_id]}),again=await f.op(job,key,op);
 assert.equal(restored.conversation.id,group.conversation.id);assert.deepEqual(again.task_ids,sent.task_ids);assert.equal(f.app.db.sqlite.prepare('SELECT COUNT(*) n FROM tasks WHERE agent_id=?').get(f.child.agent_id).n,1);assert.equal(f.app.db.sqlite.prepare("SELECT COUNT(*) n FROM conversations WHERE name='崩溃恢复群'").get().n,1);
});
test('跨群的结果不会把私有任务内容复制回来源群；失败可携带部分结果并明确回传',async t=>{
 const f=await fixture(t),member=await f.account('member'),invite=await f.owner.api('/api/invitations',{workspace_id:f.owner.wid});await member.api('/api/workspaces/join',{code:invite.code});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[member.id]});const job=await f.job();
 const group=await f.op(job,'new',{type:'conversation.create',name:'私有结果群',agent_ids:[f.child.agent_id]});await f.op(job,'dispatch',{type:'task.dispatch',conversation_id:group.conversation.id,text:'执行',calls:[{agent_id:f.child.agent_id,capability_id:'fixture.work',input:{text:'test'}}]});await f.delegate.client.event(job,'checkpoint',{phase:'watch'});await f.delegate.client.event(job,'waiting_external',{message:'等待'});
 const child=await f.child.client.poll();await f.child.client.execute(child,{'fixture.work':async()=>{throw new Error('private-output-secret');}});const resumed=await f.delegate.client.poll(),result=await f.delegate.client.collaborationResults(resumed);assert.ok(!JSON.stringify(result).includes('private-output-secret'));assert.equal(result.children[0].title,'协作任务');
 await f.delegate.client.execute(resumed,{'fixture.work':async(input,ctx)=>ctx.fail('子任务执行失败',{message:'子任务失败，请到执行群查看',collaboration:result})});const parent=await f.owner.api('/api/tasks/'+job.task_id);assert.equal(parent.status,'failed');assert.ok(parent.output.collaboration);const boot=await f.owner.api('/api/bootstrap');assert.ok(boot.conversations.find(c=>c.id===f.owner.cid).messages.some(m=>m.text==='子任务失败，请到执行群查看'));
});
test('多人群的规划目录不因名称碰巧出现在问题中而暴露发起人的私有对象',async t=>{
 const f=await fixture(t),member=await f.account('catalog-member'),invite=await f.owner.api('/api/invitations',{workspace_id:f.owner.wid});await member.api('/api/workspaces/join',{code:invite.code});await f.owner.api('/api/conversations/'+f.owner.cid+'/members',{members:[member.id]});
 const hidden=await f.owner.api('/api/agents',{workspace_id:f.owner.wid,manifest:{...manifest('hidden'),name:'协作'},scope:'private'}),hiddenGroup=await f.owner.api('/api/conversations',{workspace_id:f.owner.wid,name:'协作',members:[]}),job=await f.job(),catalog=await f.delegate.client.collaborationContext(job);
 assert.ok(!catalog.agents.some(a=>a.id===hidden.agent_id));assert.ok(!catalog.conversations.some(c=>c.id===hiddenGroup.id));assert.ok(catalog.agents.some(a=>a.id===f.child.agent_id));
});
