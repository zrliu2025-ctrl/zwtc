import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/node.mjs';
import {setTimeout as wait} from 'node:timers/promises';

test('专属小智在私聊生成回复，群内委托私下审阅，确认发回原群仅一次',async t=>{
 let simulateFailure=false;
 const received=[],modelProvider=async()=>({async respond(input){received.push(input);if(simulateFailure){simulateFailure=false;throw new Error("ENOENT: open '/fixture/private-config.env'");}return {content:input.facts.group?'周报草稿：合成测试已完成。':'私聊回复。',model:'gpt-6-test'};}});
 const app=await startServer({port:0,databasePath:':memory:',references:false,companionOptions:{modelProvider}});
 t.after(()=>app.close());
 async function req(cookie,path,data){const res=await fetch(app.url+path,{method:data?'POST':'GET',headers:{'content-type':'application/json','x-zhiwu-client':'web',cookie},body:data?JSON.stringify(data):undefined});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};}
 async function ok(cookie,path,data){const r=await req(cookie,path,data);assert.ok(r.status<300,path+JSON.stringify(r.body));return r.body;}
 async function user(key){return req('','/api/auth/register',{email:key+'@example.test',name:key,password:'Local-pet-fixture-2026'});}
 const a=await user('alpha'),b=await user('bravo'),wid=a.body.workspace_id;
 await ok(b.cookie,'/api/workspaces/join',{code:(await ok(a.cookie,'/api/invitations',{workspace_id:wid})).code});
 const group=(await ok(a.cookie,'/api/bootstrap?workspace_id='+wid)).conversations[0].id;
 const [home,other]=await Promise.all([ok(a.cookie,'/api/personal'),ok(b.cookie,'/api/personal')]);
 assert.notEqual(home.workspace_id,other.workspace_id);assert.equal((await req(b.cookie,'/api/bootstrap?workspace_id='+home.workspace_id)).status,404);
 assert.equal((await req(a.cookie,'/api/invitations',{workspace_id:home.workspace_id})).status,403);
 const post=(cid,text,client_id)=>ok(a.cookie,'/api/conversations/'+cid+'/messages',{text,client_id});
 const state=async(status)=>{for(let i=0;i<80;i++){const box=await ok(a.cookie,'/api/personal'),job=box.jobs.find(j=>j.status===status);if(job)return job;await wait(60);}assert.fail('未进入 '+status);};
 await post(home.conversation_id,'我的私人偏好记号','hello');await state('completed');
 await post(group,'合成测试已完成。','fact');
 await Promise.all([post(group,'@我的小智 整理本群周报','weekly'),post(group,'@我的小智 整理本群周报','weekly')]);
 const review=await state('waiting_approval'),publish='/api/personal/reviews/'+review.id+'/publish';
 assert.equal(received.filter(x=>x.facts.group).length,1);assert.ok(JSON.stringify(received.at(-1).facts).includes('合成测试'));assert.ok(!JSON.stringify(received.at(-1)).includes('私人偏好记号'));
 assert.equal((await ok(b.cookie,'/api/personal')).jobs.length,0);
 assert.equal((await req(b.cookie,'/api/tasks/'+review.id)).status,404);
 assert.ok(!(await ok(b.cookie,'/api/conversations/'+group+'/messages')).messages.some(m=>m.text.includes('周报草稿')));
 const payload={confirm:true,revision:review.revision,origin_id:group,content:'经我核对：合成测试已完成。'};
 assert.equal((await req(b.cookie,publish,payload)).status,404);
 assert.equal((await req(a.cookie,publish,{...payload,confirm:false})).status,409);
 assert.equal((await req(a.cookie,publish,{...payload,origin_id:other.conversation_id})).status,409);
 const sent=await Promise.all([ok(a.cookie,publish,payload),ok(a.cookie,publish,payload)]);assert.equal(sent[0].message_id,sent[1].message_id);
 const alerts=await ok(a.cookie,'/api/notifications?workspace_id='+home.workspace_id);assert.ok(alerts.notifications.find(n=>n.task_id===review.id&&n.kind==='waiting_approval')?.read_at);
 const messages=(await ok(b.cookie,'/api/conversations/'+group+'/messages')).messages;assert.equal(messages.filter(m=>m.text===payload.content).length,1);
 assert.ok((await ok(a.cookie,'/api/personal')).messages.some(m=>m.text===review.waiting.content));
 assert.equal((await ok(a.cookie,'/api/tasks/'+review.id)).output.content,payload.content);
 simulateFailure=true;
 await ok(b.cookie,'/api/conversations/'+group+'/messages',{client_id:'another-member',text:'@我的小智 请起草我的周报'});
 async function peerJob(status){
  for(let i=0;i<100;i++){const j=(await ok(b.cookie,'/api/personal')).jobs[0];if(j?.status===status)return j;await wait(60);}
  assert.fail('另一位群成员任务未进入 '+status);
 }
 const failed=await peerJob('failed');assert.doesNotMatch(failed.error,/ENOENT|private-config|\.env/);
 assert.equal((await req(a.cookie,'/api/personal/jobs/'+failed.id+'/retry',{})).status,409);
 await ok(b.cookie,'/api/personal/jobs/'+failed.id+'/retry',{});
 assert.equal((await peerJob('waiting_approval')).id,failed.id);
 assert.ok(!(await ok(a.cookie,'/api/personal')).jobs.some(j=>j.id===failed.id));
 await post(group,'@我的小智 再整理一次','another');const blocked=await state('waiting_approval');
 await ok(a.cookie,'/api/conversations/'+group+'/disband',{});
 assert.equal((await req(a.cookie,'/api/personal/reviews/'+blocked.id+'/publish',{...payload,revision:blocked.revision})).status,404);
});

test('私人小智缺少专用配置文件时读取平台默认模型',async()=>{
 const {loadOfficeTeamConfig}=await import('../extensions/office-team/config.mjs');
 const {model}=await loadOfficeTeamConfig({OFFICE_MODEL_CONFIG:'/tmp/missing-pet-'+crypto.randomUUID(),LLM_MODEL:'gpt-6-local',LLM_BASE_URL:'http://127.0.0.1:1001/v1',LLM_API_KEY:'test-key'});
 assert.equal(model.model,'gpt-6-local');assert.equal(model.apiKey,'test-key');assert.equal(model.baseUrl,'http://127.0.0.1:1001/v1');
});
