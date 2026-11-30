import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {startServer} from '../server/node.mjs';

test('秘书工作流：来源隔离、建群确认去重、偏好、跟进和每日简报',async t=>{
 const calls=[];
 const app=await startServer({port:0,databasePath:':memory:',references:false,companionOptions:{modelProvider:async()=>({async respond(input){
  calls.push(input);
  if(input.webSearch)return {content:'公开来源',model:'gpt-6-test',sources:[{kind:'web',id:'https://www.sqlite.org/',label:'SQLite'}]};
  const p=input.planningSchema?.properties;
  const object=p?.keywords?{keywords:['验收']}:p?.agenda?{name:'验收组',members:['小周'],agenda:'核对验收'}:p?.assignee?{title:'验收资料',assignee:'小周',due:''}:p?.preference?{preference:'先写结论'}:p?.draft?{summary:'还缺反馈',draft:'请同步验收进展'}:null;
  return {content:object?JSON.stringify(object):input.facts.dashboard?'简报已整理':input.facts.hits?'找到验收记录 [1]':'已整理讨论',model:'gpt-6-test'};
 }})}});
 t.after(()=>app.close());
 async function http(cookie,path,body){const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{cookie,'x-zhiwu-client':'web','content-type':'application/json'},body:body?JSON.stringify(body):undefined});return {r,d:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 async function api(cookie,path,data){const {r,d}=await http(cookie,path,data);assert.ok(r.ok,path+' '+JSON.stringify(d));return d;}
 const register=name=>http('','/api/auth/register',{name,email:crypto.randomUUID()+'@dev.test',password:'Secretary-test-2026'});
 const a=await register('小林'),b=await register('小周'),other=await register('小周'),wid=a.d.workspace_id;
 for(const u of [b,other])await api(u.cookie,'/api/workspaces/join',{code:(await api(a.cookie,'/api/invitations',{workspace_id:wid})).code});
 const home=await api(a.cookie,'/api/personal'),g=(await api(a.cookie,'/api/bootstrap?workspace_id='+wid)).conversations[0];
 const send=(cookie,cid,value,ctx)=>api(cookie,'/api/conversations/'+cid+'/messages',{text:value,client_id:crypto.randomUUID(),personal_context:ctx});
 const ref=(await send(a.cookie,g.id,'验收日期定在周五')).message_id;
 const hidden=(await send(b.cookie,(await api(b.cookie,'/api/personal')).conversation_id,'验收隐藏内容')).message_id;
 const ctx={workspace_id:wid,conversation_id:g.id,message_id:ref};
 const req=await http(a.cookie,'/api/conversations/'+home.conversation_id+'/messages',{text:'查看',client_id:'forbidden',personal_context:{...ctx,message_id:hidden}});
 assert.ok([403,404].includes(req.r.status));
 const waitJob=async(pred)=>{for(let i=0;i<200;i++){const job=(await api(a.cookie,'/api/personal')).jobs.find(pred);if(job){assert.notEqual(job.status,'failed',job.error);return job;}await delay(30);}assert.fail('等候任务超时');};
 const ask=async(text,mode,target='waiting_approval')=>{const r=await send(a.cookie,home.conversation_id,text,{...ctx,mode});return waitJob(j=>j.id===r.task_ids[0]&&[target,'failed'].includes(j.status));};
 const approve=(j,fields)=>api(a.cookie,'/api/personal/actions/'+j.id+'/confirm',{revision:j.revision,confirm:true,action:j.waiting.action,...fields});
 await ask('查验收','search','completed');let box=await api(a.cookie,'/api/personal');const citation=box.messages.find(m=>m.sources.some(r=>r.id===ref));
 assert.ok(citation);assert.ok(!JSON.stringify(citation).includes(hidden));assert.ok(!JSON.stringify(calls.filter(call=>call.text==='查验收')).includes('验收隐藏内容'));
 const form=new FormData();form.append('file',new Blob(['验证文本内容与附件权限']),'会议议题.txt');form.append('metadata',JSON.stringify({workspace_id:wid,scope:'private'}));
 const uploaded=await fetch(app.url+'/api/files',{method:'POST',headers:{cookie:a.cookie,'x-zhiwu-client':'web'},body:form});assert.equal(uploaded.status,201);const file=await uploaded.json();
 const referred=await send(a.cookie,home.conversation_id,'看看这份附件',{workspace_id:wid,file_id:file.id});await waitJob(j=>j.id===referred.task_ids[0]&&j.status==='completed');
 assert.equal(calls.find(call=>call.text==='看看这份附件').facts.file.excerpt,'验证文本内容与附件权限');
 await ask('查网页 SQLite 文档','auto','completed');const outbound=calls.find(call=>call.webSearch);
 assert.deepEqual(outbound.history,[]);assert.deepEqual(outbound.facts,{});assert.ok(!JSON.stringify(outbound).includes('验收日期定在周五'));
  const group=await ask('请建一个验收群，邀请小周','auto');
 assert.deepEqual(group.waiting.unresolved,['小周']);assert.equal(group.waiting.members.length,0);
 assert.ok(!(await api(a.cookie,'/api/bootstrap?workspace_id='+wid)).conversations.some(c=>c.name==='正式验收'));
 assert.equal((await http(b.cookie,'/api/personal/actions/'+group.id+'/confirm',{confirm:true,action:'group',revision:group.revision})).r.status,404);
 const roster=(await api(a.cookie,'/api/personal/roster?workspace_id='+wid)).candidates;
 const peer=(await api(b.cookie,'/api/personal')).agent_id.slice(4);
 assert.ok(roster.some(r=>r.id===peer));
 const fields={name:'正式验收',content:'大家核对最新版',members:[peer]};
 const confirmed=await Promise.all([approve(group,fields),approve(group,fields)]);
 assert.equal(confirmed[0].sources[0].id,confirmed[1].sources[0].id);
 const groups=(await api(b.cookie,'/api/bootstrap?workspace_id='+wid)).conversations.filter(c=>c.name==='正式验收');assert.equal(groups.length,1);assert.deepEqual(groups[0].messages.map(m=>m.text),[fields.content]);assert.ok(!(await api(other.cookie,'/api/bootstrap?workspace_id='+wid)).conversations.some(c=>c.id===groups[0].id));
 const note=await ask('整理会议纪要','minutes');await approve(note,{content:'最终议事记录'});assert.ok((await api(b.cookie,'/api/conversations/'+g.id+'/messages')).messages.some(m=>m.text==='最终议事记录'));
 const pref=await ask('记住先说结论','auto');await approve(pref,{content:'先写结论'});assert.equal((await api(a.cookie,'/api/personal')).settings.preference,'先写结论');
 const follow=await ask('提醒我跟进验收资料','follow');await approve(follow,{name:'验收资料',assignee:'小周',due_at:Date.now()+100});
 await delay(120);await app.platform.services.companion.secretary.tick();await app.platform.services.companion.secretary.tick();
 const due=await waitJob(j=>j.id!==note.id&&j.status==='waiting_approval'&&j.waiting?.action==='post');assert.equal(due.waiting.content,'请同步验收进展');assert.ok(!(await api(b.cookie,'/api/conversations/'+g.id+'/messages')).messages.some(m=>m.text===due.waiting.content));
 assert.equal((await api(a.cookie,'/api/personal')).followups.length,1);await api(a.cookie,'/api/personal/followups/'+follow.id+'/done',{});assert.equal((await api(a.cookie,'/api/personal')).followups.length,0);
 await api(a.cookie,'/api/personal/settings',{preference:'先写结论',brief_time:'00:00',workspace_id:wid});
 await app.platform.services.companion.secretary.tick();await app.platform.services.companion.secretary.tick();
 for(let i=0;i<100;i++){box=await api(a.cookie,'/api/personal');if(box.messages.some(m=>m.text==='简报已整理'))break;await delay(40);}
 assert.equal(box.messages.filter(m=>m.text==='我的每日简报').length,1);assert.equal(box.messages.filter(m=>m.text==='简报已整理').length,1);
});
