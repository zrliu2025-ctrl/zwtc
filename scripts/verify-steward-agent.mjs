// Local operator verification: real tasks are handled by the independent worker.
import {readFile} from 'node:fs/promises';
import {SqliteDatabase} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
import {loadStewardConfig,writePrivateJson} from '../extensions/steward/config.mjs';

const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/verify-steward-agent.mjs --workspace-id <频道 ID>');
const config=await loadStewardConfig(),setup=JSON.parse(await readFile(config.setupFile,'utf8'));
if(setup.workspace_id!==args[1])throw new Error('指定频道与本地系统管家注册记录不一致');
const db=new SqliteDatabase(config.databasePath);
try{
 const workspace=await db.prepare('SELECT * FROM workspaces WHERE id=?').bind(setup.workspace_id).first();
 const owner=await db.prepare("SELECT * FROM principals WHERE id=? AND kind='human'").bind(workspace?.owner_id).first();
 if(!owner)throw new Error('频道没有有效所有者');
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'}),checks=[];
 for(const spec of [
  {capability:'steward.status',text:'@系统管家 请巡检当前群聊的 Agent、任务与资源状态。',input:{}},
  {capability:'steward.guide',text:'@系统管家 如何注册 Agent 并共享到指定群聊？',input:{text:'如何注册 Agent 并共享到指定群聊？'}},
  {capability:'steward.assist',text:'@系统管家 你好，请结合当前群聊介绍你能如何帮助我们使用智物、接入 Agent 和协作任务。',input:{text:'你好，请结合当前群聊介绍你能如何帮助我们使用智物、接入 Agent 和协作任务。请简洁回答。'}}
 ]){
  const response=await platform.fetch(new Request('http://127.0.0.1:4317/api/conversations/'+setup.conversation_id+'/messages',{method:'POST',headers:{'x-zhiwu-client':'web','content-type':'application/json'},body:JSON.stringify({client_id:'steward-verification-'+crypto.randomUUID(),text:spec.text,calls:[{agent_id:setup.agent_id,capability_id:spec.capability,input:spec.input}]})}));
  const sent=await response.json();if(!response.ok)throw new Error(sent.error?.message||'任务提交失败');
  const tid=sent.task_ids[0],deadline=Date.now()+90000;let task;
  console.log('已提交 '+spec.capability+'：'+tid);
  while(Date.now()<deadline){task=await db.prepare('SELECT * FROM tasks WHERE id=?').bind(tid).first();if(['completed','failed','canceled'].includes(task.status))break;await new Promise(resolve=>setTimeout(resolve,750));}
  const events=(await db.prepare('SELECT type,payload FROM task_events WHERE task_id=? ORDER BY created_at').bind(tid).all()).results.map(e=>({...e,payload:JSON.parse(e.payload)}));
  const result=await db.prepare("SELECT id,text FROM messages WHERE conversation_id=? AND json_extract(metadata,'$.artifact_task_id')=?").bind(setup.conversation_id,tid).first();
  checks.push({capability:spec.capability,task_id:tid,status:task.status,output:task.output?JSON.parse(task.output):null,events,result_returned_to_group:!!result,result_text:result?.text||null});
 }
 const agent=await db.prepare('SELECT last_seen_at FROM agents WHERE id=?').bind(setup.agent_id).first();
 const report={at:new Date().toISOString(),workspace:setup.workspace_name,conversation:setup.conversation_name,model:config.model.model,agent_recently_seen:Date.now()-agent.last_seen_at<90000,checks,real_model_answer:checks.some(c=>c.capability==='steward.assist'&&c.status==='completed'&&c.output?.model_used===true),read_only:true};
 await writePrivateJson(config.stateDirectory+'/platform-verification.json',report);
 console.log(JSON.stringify({agent_recently_seen:report.agent_recently_seen,real_model_answer:report.real_model_answer,model:report.model,checks:checks.map(c=>({capability:c.capability,status:c.status,result_returned_to_group:c.result_returned_to_group,model:c.output?.model||null,error:c.events.find(e=>e.type==='failed')?.payload.message||null}))},null,2));
 if(!report.agent_recently_seen||checks.some(c=>c.capability!=='steward.assist'&&(c.status!=='completed'||!c.result_returned_to_group)))throw new Error('系统管家本地巡检/指南链路未通过');
 if(!report.real_model_answer)process.exitCode=2;
}finally{db.close();}
