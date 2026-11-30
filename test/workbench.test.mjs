import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/node.mjs';
import {renderWorkbench,workbenchTaskSets} from '../web/workbench-ui.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const helpers={esc,icon:(name)=>`<svg data-icon="${name}"/>`,avatar:()=>'<span class="avatar"/>',systemArt:()=>'<img alt="">'};
const S={user:{id:'alice',name:'Ethan'},workspace:{id:'workspace',name:'wnds 实验室'},agents:[{id:'steward',key:'system.steward',name:'系统管家',enabled:true,status:'online',scope:'team'},{id:'secretary',key:'office.secretary',name:'群聊秘书',enabled:true,status:'offline',scope:'groups',owned:false}],chats:[{id:'group',name:'协作群',messages:[{text:'继续推进设备接入',createdAt:10}],unread:2}]};
test('工作台优先显示需要处理的任务，四项概览可切换，成果、会话和 Agent 都有真实入口',()=>{
 const data={summary:{attention:2,active:1,work_items:1,completed_today:3,unread:1},tasks:[{id:'approve',title:'审批资料',status:'waiting_approval',needs_attention:true,waiting:{message:'请确认'},conversation_name:'研发群',updated_at:10}],work_items:[{id:'work',title:'设备接入',status:'open',updated_at:10}],recent_files:[{id:'file',name:'方案.md',version:1,updated_at:10}],alerts:[]};
 const html=renderWorkbench({S,ui:{connection:'connected'},dashboard:{key:'alice:workspace',data,loadedAt:10},...helpers,now:1795662000000});
 assert.match(html,/上午好，Ethan/);assert.match(html,/id="wb-tab-attention" class="active"/);assert.match(html,/data-action="task" data-id="approve"/);assert.match(html,/data-action="office-file" data-id="file"/);assert.match(html,/data-action="dm-agent" data-id="steward"/);assert.match(html,/data-action="join-agent" data-id="secretary"/);assert.match(html,/data-action="chat" data-id="group"/);assert.match(html,/data-metric="completed_today"/);
});
test('空状态不填造任务或进度；初次加载保留占位，错误可重试，切换频道不会显示旧数据',()=>{
 const loading=renderWorkbench({S,ui:{},dashboard:{key:'alice:workspace',loading:true},...helpers});assert.match(loading,/wb-skeleton/);assert.match(loading,/>—<\/strong>/);assert.ok(!loading.includes('wb-work-row'));
 const foreign=renderWorkbench({S,ui:{},dashboard:{key:'alice:other',data:{tasks:[{id:'hidden',title:'不该出现的私有任务'}]},error:'服务暂不可用'},...helpers});assert.ok(!foreign.includes('不该出现'));assert.match(foreign,/data-action="people-dashboard-refresh"/);
 const empty=renderWorkbench({S:{...S,agents:[],chats:[]},ui:{},dashboard:{key:'alice:workspace',data:{summary:{},tasks:[],work_items:[],alerts:[],recent_files:[]}},...helpers});assert.match(empty,/暂时没有需要你处理/);assert.match(empty,/0 \/ 0 已连接/);assert.match(empty,/wb-online offline/);assert.ok(!empty.includes('aria-valuenow='));
});
test('工作单、真实零进度和今日成果有独立呈现，外部等待不会被误认为需要人工审批',()=>{
 const d={tasks:[{id:'running',title:'执行',status:'running',needs_attention:false,progress:{percent:0}},{id:'watch',title:'等待子任务',status:'waiting_external',needs_attention:false},{id:'fail',title:'失败',status:'failed',needs_attention:true}],work_items:[{id:'work',title:'项目',status:'open'}],recent_completed:[{id:'done',title:'已交付',status:'completed'}],summary:{}};
 assert.deepEqual(workbenchTaskSets(d).active.map(t=>t.id),['running','watch']);assert.deepEqual(workbenchTaskSets(d).attention.map(t=>t.id),['fail']);
 const active=renderWorkbench({S,ui:{workbenchTab:'active'},dashboard:{key:'alice:workspace',data:d},...helpers});assert.match(active,/aria-valuenow="0"/);assert.match(active,/等待结果/);
 const work=renderWorkbench({S,ui:{workbenchTab:'work'},dashboard:{key:'alice:workspace',data:d},...helpers});assert.match(work,/data-action="office-work" data-id="work"/);
 const completed=renderWorkbench({S,ui:{workbenchTab:'completed'},dashboard:{key:'alice:workspace',data:d},...helpers});assert.match(completed,/data-action="task" data-id="done"/);assert.match(completed,/wb-status green/);
});
test('工作台标题、任务提示、资料和提醒安全转义，长列表提供展开',()=>{
 const d={tasks:Array.from({length:9},(_,i)=>({id:'t'+i,title:'<script>bad</script>',status:'failed',needs_attention:true,error:'<img onerror="bad">'})),summary:{attention:9},work_items:[],recent_files:[{id:'safe',name:'<b>file</b>'}],alerts:[{id:'notice',title:'<svg onload="bad">',body:'untrusted'}]};
 const html=renderWorkbench({S,ui:{},dashboard:{key:'alice:workspace',data:d},...helpers});assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img onerror='));assert.ok(!html.includes('<b>file'));assert.match(html,/data-action="people-workbench-more"/);assert.equal((html.match(/class="wb-work-row"/g)||[]).length,4);
});

test('个人工作台的统计不受列表上限影响，保留执行中任务、个人文件与今日完成，权限隔离有效',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});t.after(()=>app.close());
 async function account(email){let cookie='';return {get cookie(){return cookie;},async api(path,data){const response=await fetch(app.url+path,{method:data?'POST':'GET',headers:{'content-type':'application/json','x-zhiwu-client':'web',cookie},...(data?{body:JSON.stringify(data)}:{})});cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;return {status:response.status,value:await response.json()};},async register(){return (await this.api('/api/auth/register',{email,name:'工作台验收',password:'Workbench-test-2026!'})).value;}};}
 const a=await account('desk-a@example.test'),b=await account('desk-b@example.test'),reg=await a.register(),other=await b.register(),wid=reg.workspace_id,uid=reg.user.id,boot=(await a.api('/api/bootstrap')).value,cid=boot.conversations[0].id;
 const manifest={schema_version:'1.0',agent_key:'fixture.dashboard',name:'工作台测试 Agent',version:'1.0.0',capabilities:[{id:'run',name:'执行',effect:'read',input_schema:{type:'object'},output_schema:{type:'object'}}]},agent=(await a.api('/api/agents',{workspace_id:wid,manifest,scope:'team'})).value;await a.api('/api/conversations/'+cid+'/members',{members:[agent.agent_id]});
 const stamp=Date.now(),ids=[];
 for(let i=0;i<45;i++){const sent=(await a.api('/api/conversations/'+cid+'/messages',{client_id:'desk-'+i,text:'个人任务'+i,calls:[{agent_id:agent.agent_id,input:{}}]})).value;ids.push(sent.task_ids[0]);const status=i<41?'waiting_approval':i===41?'queued':i===42?'running':'completed';app.db.sqlite.prepare('UPDATE tasks SET status=?,waiting=?,updated_at=? WHERE id=?').run(status,i<41?JSON.stringify({assigned_to:[uid],message:'等待确认'}):null,i===44?stamp-86400000*2:stamp,ids[i]);}
 await a.api('/api/work-items',{conversation_id:cid,title:'本人的工作单',goal:'检查概览',acceptance:[]});
 const form=new FormData();form.append('file',new Blob(['真实成果']),'我的方案.md');form.append('metadata',JSON.stringify({workspace_id:wid,scope:'private'}));const fileResponse=await fetch(app.url+'/api/files',{method:'POST',headers:{cookie:a.cookie,'x-zhiwu-client':'web'},body:form});assert.equal(fileResponse.status,201);
 const d=(await a.api('/api/dashboard?workspace_id='+wid)).value;assert.equal(d.summary.attention,41);assert.equal(d.summary.active,2);assert.equal(d.summary.completed_today,1);assert.equal(d.summary.work_items,1);assert.ok(d.tasks.some(t=>t.id===ids[42]));assert.equal(d.recent_completed.length,1);assert.equal(d.recent_completed[0].id,ids[43]);assert.equal(d.recent_files[0].name,'我的方案.md');assert.ok(d.tasks.length<=40);
 assert.equal((await b.api('/api/dashboard?workspace_id='+wid)).status,404);const own=(await b.api('/api/dashboard?workspace_id='+other.workspace_id)).value;assert.equal(own.summary.attention,0);assert.equal(own.recent_files.length,0);
});
