import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,cp,readdir,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../server/node.mjs';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';

function client(app){let cookie='';return {get cookie(){return cookie;},async request(path,data){const response=await fetch(app.url+path,{method:data?'POST':'GET',headers:{'x-zhiwu-client':'web','Content-Type':'application/json','user-agent':'ZhiwuTest/1.0',...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;return {status:response.status,value:await response.json()};},async ok(path,data,status=200){const result=await this.request(path,data);assert.equal(result.status,status,path+': '+JSON.stringify(result.value));return result.value;}};}
async function registered(app,email,name='测试成员'){const c=client(app),r=await c.ok('/api/auth/register',{email,name,password:'People-local-test-2026!'});c.uid=r.user.id;c.wid=r.workspace_id;return c;}
async function shared(a,b){const invitation=await a.ok('/api/invitations',{workspace_id:a.wid},201);await b.ok('/api/workspaces/join',{code:invitation.code});}

test('用户资料与偏好按账号保存，公开资料同步到成员，头像和默认频道受权限约束',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'people-a@example.test','原昵称'),b=await registered(app,'people-b@example.test'),outsider=await registered(app,'people-x@example.test');await shared(a,b);
 const before=await a.ok('/api/me'),avatar='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
 const changed=await a.ok('/api/me',{revision:before.revision,profile:{name:'新的昵称',department:'研发部',jobTitle:'工程师',bio:'负责 Agent 接入',avatarData:avatar},preferences:{theme:'dark',density:'comfortable',notifyTasks:false,defaultWorkspaceId:a.wid}});assert.equal(changed.profile.name,'新的昵称');assert.equal(changed.preferences.theme,'dark');assert.ok(changed.profile.avatarUrl);
 const theirs=await b.ok('/api/bootstrap?workspace_id='+a.wid),person=theirs.users.find(u=>u.id===a.uid);assert.equal(person.name,'新的昵称');assert.equal(person.department,'研发部');assert.equal(person.job_title,'工程师');assert.equal(person.email,undefined);assert.equal((await b.ok('/api/me')).preferences.theme,'light');
 const image=await fetch(app.url+changed.profile.avatarUrl,{headers:{cookie:b.cookie}});assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.equal((await fetch(app.url+changed.profile.avatarUrl,{headers:{cookie:outsider.cookie}})).status,404);
 assert.equal((await a.request('/api/me',{revision:before.revision,profile:{name:'过期覆盖'}})).status,409);assert.equal((await a.request('/api/me',{revision:changed.revision,preferences:{defaultWorkspaceId:outsider.wid}})).status,404);assert.equal((await a.request('/api/me',{revision:changed.revision,profile:{avatarData:'data:image/svg+xml;base64,PHN2Zz4='}})).status,400);assert.equal((await a.request('/api/me',{revision:changed.revision,preferences:'invalid'})).status,400);
 const results=await Promise.all(['并发甲','并发乙'].map(name=>a.request('/api/me',{revision:changed.revision,profile:{name}})));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await a.ok('/api/me')).revision,changed.revision+1);
});
test('会话列表不含凭证，可退出其他设备，修改密码保留当前设备并撤销其他会话',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'sessions-a@example.test'),b=client(app),other=await registered(app,'sessions-b@example.test');await b.ok('/api/auth/login',{email:'sessions-a@example.test',password:'People-local-test-2026!'});
 const sessions=(await a.ok('/api/auth/sessions')).sessions;assert.equal(sessions.length,2);assert.equal(sessions.filter(s=>s.current).length,1);assert.ok(sessions.every(s=>s.id&&s.userAgent==='ZhiwuTest/1.0'&&!('token_hash'in s)));const foreign=(await other.ok('/api/auth/sessions')).sessions[0].id;assert.equal((await a.request('/api/auth/sessions',{action:'revoke',sessionId:foreign})).status,404);assert.equal((await a.request('/api/auth/sessions',{action:'revoke',sessionId:sessions.find(s=>s.current).id})).status,409);
 await a.ok('/api/auth/sessions',{action:'revokeOthers'});assert.equal((await b.request('/api/me')).status,401);assert.equal((await a.ok('/api/session')).authenticated,true);await b.ok('/api/auth/login',{email:'sessions-a@example.test',password:'People-local-test-2026!'});
 assert.equal((await a.request('/api/auth/password',{currentPassword:'wrong',newPassword:'New-people-password-2026!'})).status,403);assert.equal((await a.request('/api/auth/password',{currentPassword:'People-local-test-2026!',newPassword:'short'})).status,400);await a.ok('/api/auth/password',{currentPassword:'People-local-test-2026!',newPassword:'New-people-password-2026!'});assert.equal((await b.request('/api/me')).status,401);assert.equal((await a.ok('/api/me')).profile.id,a.uid);
 assert.equal((await b.request('/api/auth/login',{email:'sessions-a@example.test',password:'People-local-test-2026!'})).status,401);await b.ok('/api/auth/login',{email:'sessions-a@example.test',password:'New-people-password-2026!'});
});
test('会话撤销会终止已连接的实时流',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'stream-revoke@example.test'),b=client(app);await b.ok('/api/auth/login',{email:'stream-revoke@example.test',password:'People-local-test-2026!'});
 const abort=new AbortController(),response=await fetch(app.url+'/api/events?workspace_id='+a.wid,{headers:{cookie:b.cookie},signal:abort.signal}),reader=response.body.getReader();await a.ok('/api/auth/sessions',{action:'revokeOthers'});let content='';const timer=setTimeout(()=>abort.abort(),4000);try{while(true){const item=await reader.read();if(item.done)break;content+=new TextDecoder().decode(item.value);}}finally{clearTimeout(timer);await reader.cancel().catch(()=>{});}assert.match(content,/auth-required/);
});
test('置顶、静音和收藏属于当前账号，收藏及工作台不暴露未加入的群聊',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'personal-a@example.test'),b=await registered(app,'personal-b@example.test'),x=await registered(app,'personal-x@example.test');await shared(a,b);const boot=await a.ok('/api/bootstrap?workspace_id='+a.wid),cid=boot.conversations[0].id,source=await a.ok(`/api/conversations/${cid}/messages`,{text:'收藏这条协作说明',client_id:'bookmark'},201);
 await a.ok(`/api/conversations/${cid}/preferences`,{pinned:true,muted:true});await a.ok(`/api/messages/${source.message_id}/bookmark`,{bookmarked:true});const current=await a.ok('/api/bootstrap?workspace_id='+a.wid),other=await b.ok('/api/bootstrap?workspace_id='+a.wid);assert.equal(current.conversation_preferences[cid].muted,true);assert.ok(current.conversation_preferences[cid].pinnedAt);assert.ok(current.bookmarked_messages.includes(source.message_id));assert.deepEqual(other.bookmarked_messages,[]);assert.equal(other.conversation_preferences[cid],undefined);assert.equal((await a.ok('/api/bookmarks?workspace_id='+a.wid)).items[0].id,source.message_id);
 assert.equal((await x.request('/api/bookmarks?workspace_id='+a.wid)).status,404);assert.equal((await x.request(`/api/messages/${source.message_id}/bookmark`,{bookmarked:true})).status,404);assert.equal((await x.request('/api/dashboard?workspace_id='+a.wid)).status,404);
 const work=await a.ok('/api/work-items',{conversation_id:cid,title:'我的待办',goal:'验证个人工作台',assignee_id:a.uid,acceptance:[]},201);assert.ok((await a.ok('/api/dashboard?workspace_id='+a.wid)).work_items.some(w=>w.id===work.id));assert.ok(!(await b.ok('/api/dashboard?workspace_id='+a.wid)).work_items.some(w=>w.id===work.id));await a.ok(`/api/messages/${source.message_id}/bookmark`,{bookmarked:false});assert.deepEqual((await a.ok('/api/bookmarks?workspace_id='+a.wid)).items,[]);
});
test('旧数据库升级保留数据并补齐资料与会话，重复迁移不重复写入',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'zwtec-migration-'));t.after(()=>rm(dir,{recursive:true,force:true}));const legacy=join(dir,'legacy-migrations');await mkdir(legacy);for(const name of await readdir(new URL('../drizzle/',import.meta.url)))if(name.endsWith('.sql')&&name<'0007')await cp(new URL('../drizzle/'+name,import.meta.url),join(legacy,name));const path=join(dir,'old.sqlite'),db=new SqliteDatabase(path);await migrate(db,legacy);const stamp=Date.now();db.sqlite.prepare("INSERT INTO principals(id,kind,name,created_at) VALUES('legacy','human','历史用户',?)").run(stamp);db.sqlite.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES('legacy-hash','legacy',?,?)").run(stamp+86400000,stamp);db.close();
 const app=await startServer({port:0,databasePath:path,references:false});t.after(()=>app.close());assert.equal(app.db.sqlite.prepare("SELECT name FROM principals WHERE id='legacy'").get().name,'历史用户');const session=app.db.sqlite.prepare("SELECT * FROM sessions WHERE user_id='legacy'").get();assert.ok(session.id.startsWith('ses_'));assert.equal(session.last_seen_at,stamp);await migrate(app.db);assert.equal(app.db.sqlite.prepare('SELECT COUNT(*) n FROM user_profiles').get().n,1);assert.equal(app.db.sqlite.prepare('SELECT COUNT(*) n FROM user_preferences').get().n,1);
});

test('通知设置与静音真正影响角标，并保留可查看的通知历史',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'notify-a@example.test'),b=await registered(app,'notify-b@example.test');await shared(a,b);const cid=(await a.ok('/api/bootstrap?workspace_id='+a.wid)).conversations[0].id;
 await a.ok(`/api/conversations/${cid}/messages`,{text:'@测试成员 请查阅说明',mentions:[b.uid],client_id:'mention'},201);const route='/api/notifications?workspace_id='+a.wid;assert.equal((await b.ok(route)).unread,1);
 await b.ok(`/api/conversations/${cid}/preferences`,{muted:true});let doc=await b.ok(route);assert.equal(doc.unread,0);assert.equal(doc.notifications.length,1);assert.equal(doc.notifications[0].silent,true);
 await b.ok(`/api/conversations/${cid}/preferences`,{muted:false});const me=await b.ok('/api/me');await b.ok('/api/me',{revision:me.revision,preferences:{notifyMentions:false}});doc=await b.ok(route);assert.equal(doc.unread,0);assert.equal(doc.notifications.length,1);assert.equal(doc.notifications[0].silent,true);const latest=await b.ok('/api/me');await b.ok('/api/me',{revision:latest.revision,preferences:{notifyMentions:true}});assert.equal((await b.ok(route)).unread,1);
});

test('工作台提醒与通知中心遵守同一资源共享权限，工作单包含有效更新时间',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const a=await registered(app,'resource-dashboard-a@example.test'),b=await registered(app,'resource-dashboard-b@example.test');await shared(a,b);const cid=(await a.ok('/api/bootstrap?workspace_id='+a.wid)).conversations[0].id;
 const resource=await a.ok('/api/resources',{workspace_id:a.wid,name:'打印机权限联调',scope:'team'},201);await app.db.prepare("INSERT INTO office_notifications(id,workspace_id,user_id,kind,title,body,resource_id,created_at) VALUES(?,?,?,'resource','打印机提醒','需要检查耗材',?,?)").bind('resource-dashboard',a.wid,b.uid,resource.id,Date.now()).run();assert.equal((await b.ok('/api/dashboard?workspace_id='+a.wid)).alerts.length,1);
 await a.ok('/api/resources/'+resource.id,{...resource,revision:resource.revision,scope:'private'});assert.equal((await b.ok('/api/dashboard?workspace_id='+a.wid)).alerts.length,0);assert.equal((await b.ok('/api/notifications?workspace_id='+a.wid)).notifications.length,0);
 await a.ok('/api/work-items',{conversation_id:cid,title:'更新时间联调',goal:'检查工作台日期',acceptance:[]},201);const dashboard=await a.ok('/api/dashboard?workspace_id='+a.wid);assert.ok(Number.isFinite(dashboard.work_items[0].updated_at));
});

test('个人归档可撤销，只有来自他人的新消息会唤回未静音会话',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});
 t.after(()=>app.close());
 const a=await registered(app,'archive-a@example.test'),b=await registered(app,'archive-b@example.test');
 await shared(a,b);
 const snapshot='/api/bootstrap?workspace_id='+a.wid,cid=(await a.ok(snapshot)).conversations[0].id;
 const path='/api/conversations/'+cid;
 const pref=await a.ok(path+'/preferences',{archived:true,pinned:true});
 assert.ok(pref.pinnedAt);
 assert.equal((await a.ok(snapshot)).conversation_preferences[cid].archived,true);
 assert.equal((await b.ok(snapshot)).conversation_preferences[cid],undefined);
 await a.ok(path+'/messages',{client_id:'own',text:'自己的消息'},201);
 assert.equal((await a.ok(snapshot)).conversation_preferences[cid].archived,true);
 await b.ok(path+'/messages',{client_id:'first',text:'新的回复'},201);
 assert.deepEqual((await a.ok(snapshot)).conversation_preferences[cid],{pinnedAt:pref.pinnedAt,archived:false,muted:false});
 await Promise.all([a.ok(path+'/preferences',{muted:true}),a.ok(path+'/preferences',{archived:true})]);
 await b.ok(path+'/messages',{client_id:'second',text:'保留在归档'},201);
 const saved=await a.ok(snapshot);
 assert.equal(saved.conversation_preferences[cid].archived,true);
 assert.ok(saved.conversations[0].messages.some(m=>m.text==='保留在归档'));
 assert.equal((await a.ok(path+'/preferences',{archived:false})).muted,true);
 assert.equal((await a.request(path+'/preferences',{archived:'false'})).status,400);
});

test('成员退出和群主解散分别撤销对应成员的访问，取消群内任务并停用群规则',async t=>{
 const app=await startServer({port:0,databasePath:':memory:',references:false});
 t.after(()=>app.close());
 const owner=await registered(app,'disband-owner@example.test'),member=await registered(app,'disband-member@example.test'),outside=await registered(app,'disband-outsider@example.test');
 await shared(owner,member);
 const snapshot='/api/bootstrap?workspace_id='+owner.wid;
 const cid=(await owner.ok(snapshot)).conversations[0].id,path='/api/conversations/'+cid;
 const other=await owner.ok('/api/conversations',{workspace_id:owner.wid,name:'另一个私有群',members:[]},201);
 const {agent_id}=await owner.ok('/api/agents',{workspace_id:owner.wid,scope:'team',manifest:{
  schema_version:'1.0',agent_key:'test.archive',version:'1.0.0',name:'群协作助手',
  capabilities:[{id:'echo',name:'回声',effect:'read',input_schema:{type:'object'},output_schema:{type:'object'}}]
 }},201);
 await owner.ok(path+'/members',{members:[agent_id]});
 const invoke=async(user,key)=>(await user.ok(path+'/messages',{client_id:key,text:'请协作',calls:[{agent_id,capability_id:'echo',input:{}}]},201)).task_ids[0];
 const ownerTask=await invoke(owner,'owner-job'),memberTask=await invoke(member,'member-job');
 const rule=await owner.ok('/api/automations',{workspace_id:owner.wid,conversation_id:cid,name:'群内提醒',agent_id,capability_id:'echo',trigger_kind:'interval',trigger_config:{minutes:60},input_template:{}},201);
 await owner.ok('/api/automations/'+rule.id+'/enabled',{enabled:true,revision:rule.revision});
 assert.equal((await member.request(path+'/disband',{})).status,403);
 assert.equal((await outside.request(path+'/disband',{})).status,404);
 assert.equal((await owner.request(path+'/leave',{})).status,409);
 const dm=await owner.ok('/api/conversations',{workspace_id:owner.wid,kind:'direct',name:'私聊',members:[member.uid]},201);
 assert.equal((await owner.request('/api/conversations/'+dm.id+'/disband',{})).status,400);
 await member.ok(path+'/leave',{});
 const status=id=>app.db.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(id).status;
 assert.equal(status(memberTask),'canceled');assert.equal(status(ownerTask),'queued');
 assert.equal((await member.request(path+'/messages')).status,404);
 assert.equal((await owner.ok(snapshot)).conversations.find(c=>c.id===cid).members.includes(member.uid),false);
 await owner.ok(path+'/members',{members:[member.uid]});
 await owner.ok(path+'/disband',{});await owner.ok(path+'/disband',{});
 for(const user of [owner,member]){
  assert.ok(!(await user.ok(snapshot)).conversations.some(c=>c.id===cid));
  assert.equal((await user.request(path+'/members',{members:[member.uid]})).status,404);
  assert.equal((await user.request(path+'/messages',{client_id:'stale',text:'过期消息'})).status,404);
  assert.equal((await user.request('/api/tasks/'+ownerTask)).status,404);
  assert.ok(app.db.sqlite.prepare("SELECT 1 FROM changes WHERE audience_user_id=? AND conversation_id IS NULL AND entity_id=? AND type='conversation.disbanded'").get(user.uid,cid));
 }
 assert.equal(status(ownerTask),'canceled');
 assert.equal(app.db.sqlite.prepare('SELECT enabled FROM automation_rules WHERE id=?').get(rule.id).enabled,0);
 assert.ok((await owner.ok(snapshot)).conversations.some(c=>c.id===other.id));
 await shared(owner,outside);
 assert.deepEqual((await outside.ok(snapshot)).conversations,[]);
});
