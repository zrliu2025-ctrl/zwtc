// Local operator check: submit a read-only task using the workspace owner's
// existing platform services. The independent worker must claim it over HTTP.
import {readFile} from 'node:fs/promises';
import {SqliteDatabase} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
import {writePrivateJson} from '../extensions/printer/agent.mjs';

const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/verify-printer-agent.mjs --workspace-id <频道 ID>');
const setup=JSON.parse(await readFile('.data/printer-agent/setup.json','utf8'));
if(args[1]!==setup.workspace_id)throw new Error('目标频道与本地 Agent 初始化记录不一致');
const db=new SqliteDatabase(process.env.DATABASE_PATH||'.data/zhiwu.sqlite');
try{
 const workspace=await db.prepare('SELECT * FROM workspaces WHERE id=?').bind(setup.workspace_id).first();
 const owner=await db.prepare("SELECT * FROM principals WHERE id=? AND kind='human'").bind(workspace?.owner_id).first();
 if(!owner)throw new Error('没有找到目标频道的有效所有者');
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'});
 const response=await platform.fetch(new Request('http://127.0.0.1:4317/api/conversations/'+setup.conversation_id+'/messages',{method:'POST',headers:{'x-zhiwu-client':'web','content-type':'application/json'},body:JSON.stringify({client_id:'printer-diagnostic-'+crypto.randomUUID(),text:'@惠普打印机助手 检查连接和打印状态，解释当前发现的问题，暂不出纸。',calls:[{agent_id:setup.agent_id,capability_id:'printer.assist',input:{text:'检查连接和打印状态，解释当前发现的问题，暂不出纸。'}}]})}));
 const submitted=await response.json();
 if(!response.ok)throw new Error(submitted.error?.message||'任务提交失败');
 const taskId=submitted.task_ids[0],deadline=Date.now()+90000;
 console.log('已向联调群提交只读任务：'+taskId);
 let task;
 while(Date.now()<deadline){
  task=await db.prepare('SELECT id,status,output FROM tasks WHERE id=?').bind(taskId).first();
  if(['completed','failed','canceled'].includes(task.status))break;
  await new Promise(resolve=>setTimeout(resolve,750));
 }
 const events=(await db.prepare('SELECT type,created_at FROM task_events WHERE task_id=? ORDER BY created_at').bind(taskId).all()).results;
 const resultMessage=await db.prepare("SELECT id FROM messages WHERE conversation_id=? AND json_extract(metadata,'$.artifact_task_id')=?").bind(setup.conversation_id,taskId).first();
 const resource=await db.prepare('SELECT status,last_reported_at,attributes FROM office_resources WHERE id=?').bind(setup.resource_id).first();
 const agent=await db.prepare('SELECT last_seen_at FROM agents WHERE id=?').bind(setup.agent_id).first();
 const result={at:new Date().toISOString(),task_id:taskId,task_status:task.status,events:events.map(e=>e.type),result_returned_to_group:!!resultMessage,agent_recently_seen:Date.now()-agent.last_seen_at<90000,resource_status:resource.status,resource_reported:!!resource.last_reported_at,resource_attributes:JSON.parse(resource.attributes),output:task.output?JSON.parse(task.output):null};
 await writePrivateJson('.data/printer-agent/platform-verification.json',result);
 console.log(JSON.stringify({task_status:result.task_status,events:result.events,result_returned_to_group:result.result_returned_to_group,agent_recently_seen:result.agent_recently_seen,resource_status:result.resource_status,device_status:result.output?.device_status,model_used:result.output?.model_used,model_error:result.output?.model_error?.code||null,printing_permitted:result.output?.facts.printingPermitted},null,2));
 if(task.status!=='completed'||!resultMessage||!result.agent_recently_seen||result.output?.facts.printingPermitted!==false)throw new Error('独立 Agent 的平台调用未通过，详见本地验证报告');
}finally{db.close();}
