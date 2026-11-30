import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';

const base=new URL(process.argv[2]||'http://127.0.0.1:4317');
if(!['127.0.0.1','localhost','[::1]'].includes(base.hostname))throw new Error('测试账号脚本仅允许连接本地服务');
const file=resolve('.data/fixtures/demo-users.json'),credentials=resolve('.data/fixtures/测试账号.md'),report=resolve('.data/fixtures/multi-user-result.json');
await mkdir(dirname(file),{recursive:true,mode:0o700});
let fixture;try{fixture=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;fixture={network_name:'多人协作联调 · 测试网络',accounts:[['admin','管理员'],['dev','研发'],['office','行政'],['finance','财务'],['member','协作成员'],['isolated','隔离账号']].map(([key,label])=>({key,email:key+'@zwtec.test',name:'测试 · '+label,password:'Zw-'+randomBytes(18).toString('base64url')}))};}
const save=()=>writeFile(file,JSON.stringify(fixture,null,2)+'\n',{mode:0o600});await save();
const clients=new Map();
function client(account){let cookie='';return {account,get cookie(){return cookie;},async request(path,data){const r=await fetch(new URL(path,base),{method:data?'POST':'GET',headers:{'x-zhiwu-client':'web','Content-Type':'application/json',...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const value=await r.json();return {status:r.status,value};},async ok(path,data,status=200){const r=await this.request(path,data);assert.equal(r.status,status,path+': '+JSON.stringify(r.value));return r.value;}};}
for(const account of fixture.accounts){const c=client(account);if(!account.id){const r=await c.request('/api/auth/register',{email:account.email,name:account.name,password:account.password,workspace_name:account.key==='admin'?fixture.network_name:'个人测试网络 · '+account.name.replace('测试 · ','')});if(r.status===200){account.id=r.value.user.id;account.personal_workspace_id=r.value.workspace_id;await save();}else assert.equal(r.status,409,JSON.stringify(r.value));}
 const signed=await c.ok('/api/auth/login',{email:account.email,password:account.password});account.id=signed.user.id;clients.set(account.key,c);await save();}
const admin=clients.get('admin'),isolated=clients.get('isolated'),shared=fixture.accounts.filter(a=>a.key!=='isolated');
const networks=(await admin.ok('/api/workspaces')).workspaces;const fixtureId=fixture.workspace_id||admin.account.personal_workspace_id||'ws_'+admin.account.id;fixture.workspace_id=networks.find(w=>w.id===fixtureId)?.id;
assert.ok(fixture.workspace_id,'测试网络未找到');const invite=await admin.ok('/api/invitations',{workspace_id:fixture.workspace_id,max_uses:10},201);
for(const a of shared.filter(a=>a.key!=='admin'))await clients.get(a.key).ok('/api/workspaces/join',{code:invite.code});
let boot=await admin.ok('/api/bootstrap?workspace_id='+fixture.workspace_id);fixture.conversation_id=fixture.conversation_id||boot.conversations.find(c=>c.kind==='group'&&c.name==='团队协作')?.id;assert.ok(fixture.conversation_id);
if(!fixture.private_conversation_id){fixture.private_conversation_id=(await admin.ok('/api/conversations',{workspace_id:fixture.workspace_id,name:'权限隔离验证（管理员与研发）',members:[clients.get('dev').account.id]},201)).id;await save();}
const checks=[];const check=(name,pass)=>{assert.ok(pass,name);checks.push({name,passed:true});};
const start=Date.now(),round=String(start),wid=fixture.workspace_id,cid=fixture.conversation_id;
const snapshots=await Promise.all(shared.map(a=>clients.get(a.key).ok('/api/bootstrap?workspace_id='+wid)));
check('5 个独立账号同时登录且身份不同',new Set(snapshots.map(s=>s.user.id)).size===5);
check('5 个账号属于同一测试网络',snapshots.every(s=>s.workspace.id===wid&&s.users.length===5));
const controllers=[],eventIds=shared.map(()=>new Set()),streamTasks=[];
for(let i=0;i<shared.length;i++){const c=clients.get(shared[i].key),abort=new AbortController();controllers.push(abort);const r=await fetch(new URL(`/api/events?workspace_id=${wid}&cursor=${snapshots[i].cursor}`,base),{headers:{cookie:c.cookie},signal:abort.signal});assert.equal(r.status,200);streamTasks.push((async()=>{const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='';try{while(true){const next=await reader.read();if(next.done)break;buffer+=decoder.decode(next.value,{stream:true});let end;while((end=buffer.indexOf('\n\n'))>=0){const block=buffer.slice(0,end);buffer=buffer.slice(end+2);const data=block.match(/^data: (.+)$/m);if(data){const event=JSON.parse(data[1]);if(event.type==='message.created')eventIds[i].add(event.entity_id);}}}}catch(e){if(e.name!=='AbortError')throw e;}finally{await reader.cancel().catch(()=>{});}})());}
const sent=await Promise.all(shared.map(a=>clients.get(a.key).ok(`/api/conversations/${cid}/messages`,{text:`【多人联调】${a.name}已加入协作，场次 ${round}`,client_id:'multi-'+round+'-'+a.key},201)));
const expected=sent.map(m=>m.message_id);for(let i=0;i<50&&!eventIds.every(ids=>expected.every(id=>ids.has(id)));i++)await new Promise(r=>setTimeout(r,200));
for(const abort of controllers)abort.abort();await Promise.all(streamTasks);check('5 个在线会话都收到全部群聊消息的实时事件',eventIds.every(ids=>expected.every(id=>ids.has(id))));
const after=await Promise.all(shared.map(a=>clients.get(a.key).ok('/api/bootstrap?workspace_id='+wid)));check('所有成员读取到相同的 5 条新消息',after.every(s=>expected.every(id=>s.conversations.find(c=>c.id===cid).messages.some(m=>m.id===id))));
const duplicate=await admin.ok(`/api/conversations/${cid}/messages`,{text:`【多人联调】${admin.account.name}已加入协作，场次 ${round}`,client_id:'multi-'+round+'-admin'},201);check('消息重试不重复写入',duplicate.deduplicated===true&&duplicate.message_id===expected[0]);
check('隔离账号不能读取其他网络',(await isolated.request('/api/bootstrap?workspace_id='+wid)).status===404);
check('隔离账号不能读取或写入协作群',(await isolated.request(`/api/conversations/${cid}/messages`)).status===404&&(await isolated.request(`/api/conversations/${cid}/messages`,{text:'越权测试',client_id:'denied-'+round})).status===404);
const finance=clients.get('finance');check('普通成员不能创建管理员邀请码',(await finance.request('/api/invitations',{workspace_id:wid})).status===403);
check('同网络普通成员不能查看未加入的私有群',(await finance.request(`/api/conversations/${fixture.private_conversation_id}/messages`)).status===404);
const same=client(admin.account);await same.ok('/api/auth/login',{email:admin.account.email,password:admin.account.password});check('同账号两个会话都可使用',(await same.ok('/api/session')).user.id===admin.account.id);await same.ok('/api/auth/logout',{});check('退出一个会话不会退出其他会话',(await admin.ok('/api/session')).authenticated===true);
const agent=boot.agents.find(a=>a.name==='文字统计助手');assert.ok(agent);const cap=agent.manifest.capabilities[0];const dispatched=await Promise.all(shared.map(a=>clients.get(a.key).ok(`/api/conversations/${cid}/messages`,{text:`@文字统计助手 多人协作验收：${a.name}`,client_id:'agent-'+round+'-'+a.key,calls:[{agent_id:agent.id,capability_id:cap.id,input:{text:'多人协作验收：'+a.name}}]},201)));
let tasks=[];for(let i=0;i<80;i++){tasks=await Promise.all(dispatched.map((r,j)=>clients.get(shared[j].key).ok('/api/tasks/'+r.task_ids[0])));if(tasks.every(t=>t.status==='completed'))break;await new Promise(r=>setTimeout(r,200));}
check('5 位成员分别调用 Agent，任务真实完成并生成输出',tasks.every(t=>t.status==='completed'&&t.output));
check('非维护者不能修改共享 Agent',(await finance.request('/api/agents/'+agent.id+'/enabled',{enabled:true})).status===403);
await save();const result={completed_at:new Date().toISOString(),duration_ms:Date.now()-start,workspace_id:wid,conversation_id:cid,accounts:fixture.accounts.map(({password,...a})=>a),checks,task_ids:tasks.map(t=>t.id)};await writeFile(report,JSON.stringify(result,null,2)+'\n',{mode:0o600});
const markdown='# 本地测试账号\n\n仅用于本地多人协作联调。登录地址：'+base.origin+'\n\n共同测试网络：'+fixture.network_name+'\n\n| 角色 | 邮箱 | 密码 | 共同网络权限 |\n| --- | --- | --- | --- |\n'+fixture.accounts.map(a=>`| ${a.name} | ${a.email} | ${a.password} | ${a.key==='isolated'?'独立网络，用于隔离测试':a.key==='admin'?'负责人 / 管理员':'普通成员'} |`).join('\n')+'\n\n请使用不同浏览器、不同浏览器配置或无痕窗口模拟不同账号；同一浏览器普通标签页共享登录状态。\n\n验证结果：'+checks.length+' 项检查通过。详细记录：multi-user-result.json。\n';await writeFile(credentials,markdown,{mode:0o600});
console.log(JSON.stringify({accounts:fixture.accounts.map(a=>({email:a.email,name:a.name})),checks_passed:checks.length,credentials,report},null,2));
