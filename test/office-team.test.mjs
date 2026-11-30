import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
import {normalizeManifest,dataTools} from '../core/contracts.mjs';
import {officeTeamManifests} from '../extensions/office-team/manifests.mjs';
import {createOfficeTeamService} from '../extensions/office-team/agent.mjs';
import {createStewardService} from '../extensions/steward/agent.mjs';
import {createStewardContext} from '../extensions/steward/context.mjs';

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'office-team-')),databasePath=join(dir,'db.sqlite');let app=await startServer({port:0,databasePath,references:false});t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
 async function req(path,data,{cookie='',form}={}){const r=await fetch(app.url+path,{method:data!==undefined||form?'POST':'GET',headers:{'x-zhiwu-client':'web',...(cookie?{cookie}:{}),...(!form?{'content-type':'application/json'}:{})},...(form?{body:form}:data!==undefined?{body:JSON.stringify(data)}:{})});const value=await r.json();return {status:r.status,value,cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie};}
 const reg=await req('/api/auth/register',{name:'办公室主人',email:'office-owner@example.test',password:'Office-test-2026!'}),cookie=reg.cookie,api=async(path,data)=>{const r=await req(path,data,{cookie});assert.ok(r.status<300,JSON.stringify(r));return r.value;},boot=await api('/api/bootstrap'),wid=boot.workspace.id,cid=boot.conversations[0].id;
 const agents=[];
 for(const manifest of officeTeamManifests){const a=await api('/api/agents',{workspace_id:wid,manifest,scope:'team'});await api('/api/conversations/'+cid+'/members',{members:[a.agent_id]});agents.push({...a,manifest,client:new AgentClient({platformUrl:app.url,agentToken:a.token})});}
 async function send(key,cap,text='请处理当前群聊',extra={}){const a=agents.find(a=>a.manifest.agent_key==='office.'+key),s=await api('/api/conversations/'+cid+'/messages',{client_id:crypto.randomUUID(),text,calls:[{agent_id:a.agent_id,capability_id:cap,input:{text,...extra}}]}),job=await a.client.poll();assert.equal(job?.task_id,s.task_ids[0]);return {a,job};}
 async function upload(name,content,scope='groups',groups=[cid]){const form=new FormData();form.append('file',new Blob([content]),name);form.append('metadata',JSON.stringify({workspace_id:wid,scope,groups}));const r=await req('/api/files',undefined,{cookie,form});assert.equal(r.status,201,JSON.stringify(r));return r.value;}
 return {get app(){return app;},req,api,cookie,wid,cid,agents,send,upload,databasePath,async restart(){await app.close();app=await startServer({port:0,databasePath,references:false});for(const a of agents)a.client=new AgentClient({platformUrl:app.url,agentToken:a.token});}};
}
function model({fail=false,invalidCitation=false}={}){let calls=0;return {get calls(){return calls;},async respond({facts,planningSchema}){calls++;assert.ok(planningSchema);if(fail)throw new Error('模型服务暂不可用');const s=facts.sources.at(-1),plan={title:'办公室实施方案',content:'根据现有资料整理目标与下一步，未明确的信息待确认。',summary:'已整理讨论与行动建议。',citations:s?[{source_id:invalidCitation?'invented':s.id,quote:s.content.slice(0,80)}]:[],action_items:[{title:'确认设备接入方案',source_ids:s?[s.id]:[]}]};return {content:JSON.stringify(plan),model:'gpt-6-fixture'};}};}
async function execute(f,key,cap,text,extra,m=model()){
 const {a,job}=await f.send(key,cap,text,extra),service=createOfficeTeamService({client:a.client,model:m});await a.client.execute(job,service.handlers);return {a,job,task:await f.api('/api/tasks/'+job.task_id),model:m};
}

test('四个清单有独立职责；数据工具不能通过只读能力或未知标识扩大授权',()=>{
 for(const manifest of officeTeamManifests)assert.equal(normalizeManifest(manifest).version,'1.0.0');
 const manifest=structuredClone(officeTeamManifests[0]);manifest.capabilities[0].data_tools=['files.create'];assert.throws(()=>normalizeManifest(manifest),/写入/);manifest.capabilities[0].data_tools=['shell.exec'];assert.throws(()=>normalizeManifest(manifest),/能力|清单/);
});
test('秘书读取请求前的当前群讨论，返回可核验来源，不创建工作单；无讨论明确提示',async t=>{
 const f=await fixture(t),empty=await execute(f,'secretary','secretary.summarize','总结当前讨论');assert.equal(empty.task.status,'completed');assert.equal(empty.model.calls,0);
 const sent=await f.api('/api/conversations/'+f.cid+'/messages',{client_id:'discussion',text:'已决定先完成打印机网络检查，暂不打印。'}),done=await execute(f,'secretary','secretary.summarize','总结讨论和待确认事项');
 assert.equal(done.task.status,'completed',done.task.error);assert.ok(done.task.output.sources.some(s=>s.message_id===sent.message_id));assert.equal((await f.api('/api/work-items?workspace_id='+f.wid)).work_items.length,0);
});
test('文档助手通过实际工具保存群共享成果，重复操作不产生新文件，重启后仍可读取',async t=>{
 const f=await fixture(t),file=await f.upload('参考.md','设备接入必须先检查连通性。'),done=await execute(f,'document','document.compose','根据参考资料生成接入方案',{file_ids:[file.id]});assert.equal(done.task.status,'completed',done.task.error);
 const artifact=done.task.output.artifacts[0],detail=await f.api('/api/files/'+artifact.id);assert.equal(detail.scope,'groups');assert.deepEqual(detail.groups,[f.cid]);assert.equal(detail.source_task_id,done.job.task_id);
 const {a,job}=await f.send('document','document.compose','起草通知');const args={name:'测试.md',content:'真实保存的正文'},one=await a.client.tool(job,'files.create',args,'same'),two=await a.client.tool(job,'files.create',args,'same');assert.equal(one.file.id,two.file.id);assert.equal(two.deduplicated,true);await assert.rejects(a.client.tool(job,'files.create',{...args,content:'不同正文'},'same'),e=>e.code==='TOOL_ACTION_CONFLICT');
 await a.client.event(job,'completed',{output:done.task.output});await f.restart();assert.equal((await f.api('/api/files/'+artifact.id)).current_version,1);
});
test('知识库只有显式纳入的本群资料；更新、撤销共享立即排除旧索引，无资料不伪造回答',async t=>{
 const f=await fixture(t),file=await f.upload('设备借用制度.txt','实验室设备借用需要登记设备名称，并由负责人确认。'),none=await execute(f,'knowledge','knowledge.answer','设备借用需要什么');assert.equal(none.task.output.source,'local');assert.equal(none.model.calls,0);
 const indexed=await execute(f,'knowledge','knowledge.index','请将这个文件纳入知识库',{file_ids:[file.id]});assert.equal(indexed.task.status,'completed',indexed.task.error);
 const answer=await execute(f,'knowledge','knowledge.answer','设备借用需要什么');assert.equal(answer.task.status,'completed',answer.task.error);assert.equal(answer.task.output.sources[0].file_id,file.id);assert.equal(answer.task.output.sources[0].version,1);
 const form=new FormData();form.append('file',new Blob(['设备借用现在需要填写新登记表。']),'设备借用制度.txt');const version=await f.req('/api/files/'+file.id+'/versions',undefined,{cookie:f.cookie,form});assert.equal(version.status,201,JSON.stringify(version));
 const stale=await execute(f,'knowledge','knowledge.answer','设备借用需要什么');assert.equal(stale.model.calls,0);await execute(f,'knowledge','knowledge.index','更新文件到知识库',{file_ids:[file.id]});
 await f.api('/api/files/'+file.id+'/sharing',{scope:'private',groups:[]});const revoked=await execute(f,'knowledge','knowledge.answer','设备借用需要什么');assert.equal(revoked.model.calls,0);assert.equal(revoked.task.output.sources.length,0);
});
test('知识纳入缺少文件可待补充后继续；询问方法不自动建立索引',async t=>{
 const f=await fixture(t),file=await f.upload('流程.txt','设备登记流程需要负责人确认。'),first=await execute(f,'knowledge','knowledge.index','把资料纳入知识库');assert.equal(first.task.status,'waiting_input');
 await f.api('/api/tasks/'+first.job.task_id+'/signals',{signal_id:'file',payload:{file_id:file.id}});const resumed=await first.a.client.poll();await first.a.client.execute(resumed,createOfficeTeamService({client:first.a.client,model:model()}).handlers);assert.equal((await f.api('/api/tasks/'+first.job.task_id)).status,'completed');
 const query=await execute(f,'knowledge','knowledge.index','如何操作？');assert.equal(query.task.status,'failed');assert.equal(f.app.db.sqlite.prepare('SELECT COUNT(*) n FROM knowledge_documents').get().n,1);
});
test('项目创建有真实工作单、发起人为负责人、验收未勾选；督办使用实际状态，不替人验收',async t=>{
 const f=await fixture(t),done=await execute(f,'project','project.create','创建打印机接入项目工作单，先排查网络再检查设备。');assert.equal(done.task.status,'completed',done.task.error);const work=await f.api('/api/work-items/'+done.task.output.work_items[0].id);assert.equal(work.status,'open');assert.equal(work.owner_id,work.assignee_id);assert.ok(work.acceptance.every(a=>!a.checked));assert.ok(work.tasks.some(t=>t.id===done.job.task_id));
 const tracking=await execute(f,'project','project.track','总结项目进度');assert.equal(tracking.task.status,'completed',tracking.task.error);assert.match(tracking.task.output.content,/待开始/);assert.equal((await f.api('/api/work-items/'+work.id)).status,'open');
 const inquiry=await execute(f,'project','project.create','介绍一下怎么使用');assert.equal(inquiry.task.status,'failed');assert.equal((await f.api('/api/work-items?workspace_id='+f.wid)).work_items.length,1);
});
test('任务工具校验租约、能力声明、当前成员及文件群权限，不能读取其他群或私有文件',async t=>{
 const f=await fixture(t),privateFile=await f.upload('秘密.txt','不能泄露的内容','private',[]),{a,job}=await f.send('document','document.compose','整理资料');await assert.rejects(a.client.tool(job,'files.read',{file_id:privateFile.id}),e=>e.code==='FILE_SCOPE_DENIED');
 await assert.rejects(a.client.tool(job,'work_items.create',{title:'x',goal:'x',acceptance:[]},'denied'),e=>e.code==='DATA_TOOL_DENIED');await assert.rejects(a.client.tool(job,'conversation.read',{conversation_id:'other'}),e=>e.code==='SCHEMA_VALIDATION_FAILED');
 const files=await a.client.tool(job,'files.search',{});assert.ok(!files.files.some(f=>f.id===privateFile.id));
 await f.api('/api/tasks/'+job.task_id+'/control',{action:'pause'});await assert.rejects(a.client.tool(job,'conversation.read'),e=>e.code==='LEASE_LOST');
});
test('伪造引文与模型错误回传失败，不产生文件或工作单',async t=>{
 const f=await fixture(t);await f.api('/api/conversations/'+f.cid+'/messages',{client_id:'facts',text:'已确定本周先检查设备。'});
 const wrong=await execute(f,'document','document.compose','总结并生成文档',{},model({invalidCitation:true}));assert.equal(wrong.task.status,'failed');assert.match(wrong.task.error,/引用/);
 const failed=await execute(f,'project','project.create','创建专题工作单',{},model({fail:true}));assert.equal(failed.task.status,'failed');assert.equal((await f.api('/api/files?workspace_id='+f.wid)).files.length,0);assert.equal((await f.api('/api/work-items?workspace_id='+f.wid)).work_items.length,0);
});
test('工具并发重试、崩溃恢复和内容冲突不会重复创建工作单或验收活动',async t=>{
 const f=await fixture(t),{a,job}=await f.send('project','project.create','创建工作单'),args={title:'恢复测试',goal:'检查幂等恢复',acceptance:['负责人确认']};
 const both=await Promise.all([a.client.tool(job,'work_items.create',args,'create'),a.client.tool(job,'work_items.create',args,'create')]);assert.equal(both[0].work_item.id,both[1].work_item.id);
 const bad=await a.client.request('/api/agent/tools',{task_id:job.task_id,lease_token:job.lease_token,tool:'work_items.create',action_key:'create',args:{...args,title:'不同内容'}}).catch(e=>e);assert.equal(bad.code,'TOOL_ACTION_CONFLICT');
 f.app.db.sqlite.prepare("UPDATE agent_tool_actions SET result='{\"pending\":true}',created_at=0 WHERE task_id=? AND action_key='create'").run(job.task_id);await f.restart();const resumed=await a.client.tool(job,'work_items.create',args,'create');assert.equal(resumed.work_item.id,both[0].work_item.id);const work=await f.api('/api/work-items/'+resumed.work_item.id);assert.equal(work.events.length,1);assert.equal((await f.api('/api/work-items?workspace_id='+f.wid)).work_items.length,1);
});
test('个人单聊生成的文档仅自己可见；群聊不能读取同一用户的私有文件',async t=>{
 const f=await fixture(t),a=f.agents.find(a=>a.manifest.agent_key==='office.document'),direct=await f.api('/api/conversations',{workspace_id:f.wid,name:'与文档助手对话',kind:'direct',members:[a.agent_id]});
 await f.api('/api/conversations/'+direct.id+'/messages',{client_id:'dm-doc',text:'起草一份通知',calls:[{agent_id:a.agent_id,input:{text:'起草一份通知'}}]});const job=await a.client.poll();await a.client.execute(job,createOfficeTeamService({client:a.client,model:model()}).handlers);const task=await f.api('/api/tasks/'+job.task_id);assert.equal(task.status,'completed',task.error);const file=await f.api('/api/files/'+task.output.artifacts[0].id);assert.equal(file.scope,'private');
 const groupJob=await f.send('document','document.compose','读取资料');await assert.rejects(a.client.tool(groupJob.job,'files.read',{file_id:file.id}),e=>e.code==='FILE_SCOPE_DENIED');
});
test('历史与索引按群隔离，文件格式失败可恢复，成员撤销后旧租约也不能继续读数据',async t=>{
 const f=await fixture(t),a=f.agents.find(a=>a.manifest.agent_key==='office.document'),other=await f.api('/api/conversations',{workspace_id:f.wid,name:'隔离群',members:[a.agent_id]});await f.api('/api/conversations/'+other.id+'/messages',{client_id:'private-message',text:'其他群的保密讨论'});
 const {job}=await f.send('document','document.compose','读取本群资料'),history=await a.client.tool(job,'conversation.read');assert.ok(!JSON.stringify(history).includes('其他群的保密讨论'));
 const pdf=await f.upload('资料.pdf','binary-pdf-placeholder');await assert.rejects(a.client.tool(job,'files.read',{file_id:pdf.id}),e=>e.code==='TEXT_FILE_REQUIRED');
 f.app.db.sqlite.prepare('DELETE FROM conversation_members WHERE conversation_id=? AND principal_id=?').run(f.cid,a.agent_id);await assert.rejects(a.client.tool(job,'conversation.read'),e=>e.code==='AGENT_NOT_IN_CONVERSATION');
});
test('多个长参考文件都有输入预算，来源更新或撤销后不发布过时模型回答',async t=>{
 const f=await fixture(t),files=[];for(let i=0;i<8;i++)files.push(await f.upload('参考'+i+'.txt','设备资料'+i+'：'+'内容'.repeat(6000)));
 let captured;const stub=model(),boundedModel={respond:async args=>{captured=args.facts.sources;return stub.respond(args);}};
 const done=await execute(f,'document','document.compose','根据全部参考资料起草方案',{file_ids:files.map(f=>f.id)},boundedModel);assert.equal(done.task.status,'completed',done.task.error);assert.equal(captured.filter(s=>files.some(f=>f.id===s.id)).length,8);assert.ok(captured.reduce((n,s)=>n+s.content.length,0)<=30000);assert.match(done.task.output.scope,/长资料已截取/);
 await execute(f,'knowledge','knowledge.index','请将资料纳入知识库',{file_ids:[files[0].id]});
 const revoking={respond:async args=>{const result=await stub.respond(args);await f.api('/api/files/'+files[0].id+'/sharing',{scope:'private',groups:[]});return result;}};
 const answer=await execute(f,'knowledge','knowledge.answer','设备资料内容',{},revoking);assert.equal(answer.task.status,'failed');assert.equal(answer.task.output,null);
});
test('系统管家通过通用能力目录调用全部四个 Agent，父子状态与文件工作单结果回到同一群',async t=>{
 const f=await fixture(t),file=await f.upload('办公室设备流程.txt','设备登记需要记录设备名称，并由负责人确认。');await execute(f,'knowledge','knowledge.index','请把文件纳入知识库',{file_ids:[file.id]});await f.api('/api/conversations/'+f.cid+'/messages',{client_id:'team-discussion',text:'本周目标是完善设备登记，先整理方案，再由负责人确认。'});
 const manifest=JSON.parse(await readFile(new URL('../examples/system-steward.manifest.json',import.meta.url),'utf8')),steward=await f.api('/api/agents',{workspace_id:f.wid,manifest,scope:'team'});await f.api('/api/conversations/'+f.cid+'/members',{members:[steward.agent_id]});
 const client=new AgentClient({platformUrl:f.app.url,agentToken:steward.token}),context=createStewardContext({databasePath:f.databasePath,workspaceId:f.wid,agentId:steward.agent_id,platformUrl:f.app.url});t.after(()=>context.close());
 const requests=[['office.secretary','secretary.summarize','总结本群讨论和待办'],['office.document','document.compose','根据本群讨论起草设备登记方案'],['office.knowledge','knowledge.answer','设备登记需要记录什么'],['office.project','project.create','创建设备登记专题工作单，目标是完成登记方案并由负责人确认']];
 const planner={respond:async({facts})=>{const calls=requests.map(([key,cap,text])=>({agent_id:facts.collaborationCatalog.agents.find(a=>a.capabilities.some(c=>c.id===cap)).id,capability_id:cap,input_json:JSON.stringify({text})}));return {model:'gpt-6-fixture',content:JSON.stringify({intent:'execute',reply:'分派四项协作任务',missing:[],steps:[{key:'dispatch',action:'task.dispatch',group_ref:'current',name:'',agent_ids:[],calls}]})};}};
 const sent=await f.api('/api/conversations/'+f.cid+'/messages',{client_id:'four-agents',text:'@系统管家 请让四个 Agent 分别执行总结、文档、知识问答和创建工作单',calls:[{agent_id:steward.agent_id,input:{text:'请分派群聊秘书、文档助手、知识库助手和项目督办完成协作，并创建设备登记专题工作单。'}}]});
 const root=await client.poll();await client.execute(root,createStewardService({client,context,model:planner}).handlers);assert.equal((await f.api('/api/tasks/'+root.task_id)).status,'waiting_external');
 for(const a of f.agents){const job=await a.client.poll();assert.ok(job,a.manifest.name);await a.client.execute(job,createOfficeTeamService({client:a.client,model:model()}).handlers);assert.equal((await f.api('/api/tasks/'+job.task_id)).status,'completed');}
 const resumed=await client.poll();assert.equal(resumed.task_id,sent.task_ids[0]);await client.execute(resumed,createStewardService({client,context,model:planner}).handlers);const parent=await f.api('/api/tasks/'+root.task_id);assert.equal(parent.status,'completed',parent.error);assert.equal(parent.output.collaboration.children.length,4);assert.ok(parent.output.collaboration.children.every(c=>c.status==='completed'&&c.result_returned_to_group));assert.equal((await f.api('/api/work-items?workspace_id='+f.wid)).work_items.length,1);assert.equal((await f.api('/api/files?workspace_id='+f.wid)).files.length,2);
});
