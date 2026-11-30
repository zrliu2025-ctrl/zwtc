// Creates a local owner-only demonstration with the two read-only reference Agents.
import {SqliteDatabase} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
import {readFile} from 'node:fs/promises';
import {loadStewardConfig,writePrivateJson} from '../extensions/steward/config.mjs';
const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/verify-steward-collaboration.mjs --workspace-id <频道 ID>');
const config=await loadStewardConfig(),setup=JSON.parse(await readFile(config.setupFile,'utf8'));
if(setup.workspace_id!==args[1])throw new Error('目标频道与系统管家注册记录不同');
if(!/^gpt-6/.test(config.model.model))throw new Error('本次验收仅使用用户指定的 GPT-6 系列');
const db=new SqliteDatabase(config.databasePath);
try{
 const workspace=await db.prepare('SELECT * FROM workspaces WHERE id=?').bind(setup.workspace_id).first(),owner=await db.prepare('SELECT * FROM principals WHERE id=?').bind(workspace.owner_id).first();
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'}),suffix=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replaceAll('/','-'),name='系统管家协作验收 '+suffix;
 const prompt=`请直接执行：新建群聊「${name}」，邀请文字统计助手和清单整理助手加入。将文本「智物让人与Agent一起工作」交给文字统计助手统计；将文本「登记设备\n安排巡检\n检查结果」交给清单整理助手整理成清单。请在新群里分派这两个任务并回传执行结果。`;
 const response=await platform.fetch(new Request('http://127.0.0.1:4317/api/conversations/'+setup.conversation_id+'/messages',{method:'POST',headers:{'x-zhiwu-client':'web','content-type':'application/json'},body:JSON.stringify({client_id:'collaboration-demo-'+crypto.randomUUID(),text:'@系统管家 '+prompt,calls:[{agent_id:setup.agent_id,capability_id:'steward.assist',input:{text:prompt}}]})}));
 const sent=await response.json();if(!response.ok)throw new Error(sent.error?.message||'提交失败');
 const taskId=sent.task_ids[0],deadline=Date.now()+150000;let task,lastStatus='';
 console.log('已提交 GPT-6 真实协作任务：'+taskId);
 while(Date.now()<deadline){task=await db.prepare('SELECT * FROM tasks WHERE id=?').bind(taskId).first();if(task.status!==lastStatus){console.log('管家状态：'+task.status);lastStatus=task.status;}if(['completed','failed','canceled','waiting_input'].includes(task.status))break;await new Promise(resolve=>setTimeout(resolve,750));}
 const group=await db.prepare('SELECT id,name FROM conversations WHERE disbanded_at IS NULL AND workspace_id=? AND name=?').bind(setup.workspace_id,name).first();
 const children=(await db.prepare('SELECT c.id,c.status,c.agent_id,c.output,c.error FROM delegated_task_links l JOIN tasks c ON c.id=l.child_task_id WHERE l.parent_task_id=? ORDER BY c.created_at').bind(taskId).all()).results;
 const memberCount=group?(await db.prepare('SELECT COUNT(*) n FROM conversation_members WHERE conversation_id=?').bind(group.id).first()).n:0;
 const resultCount=group?(await db.prepare("SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND kind='task_output'").bind(group.id).first()).n:0;
 const operations=(await db.prepare('SELECT action_key,action,status,result FROM delegated_actions WHERE task_id=? ORDER BY created_at').bind(taskId).all()).results;
 const report={at:new Date().toISOString(),model:config.model.model,parent_task_id:taskId,parent_status:task.status,parent_error:task.error,waiting:task.waiting?JSON.parse(task.waiting):null,output:task.output?JSON.parse(task.output):null,group,member_count:memberCount,result_messages_in_target:resultCount,children:children.map(c=>({...c,output:c.output?JSON.parse(c.output):null})),operations:operations.map(o=>({...o,result:o.result?JSON.parse(o.result):null})),real_api:true};
 await writePrivateJson(config.stateDirectory+'/collaboration-verification.json',report);
 console.log(JSON.stringify({parent_status:task.status,group:group?.name||null,members:memberCount,children:children.map(c=>({id:c.id,status:c.status})),results_in_target:resultCount,model:report.model,error:task.error||null,waiting:report.waiting?.message||null},null,2));
 if(task.status!=='completed'||!group||memberCount!==4||children.length!==2||children.some(c=>c.status!=='completed')||resultCount<2)throw new Error('真实协作验收未通过，详细结果已保存。');
}finally{db.close();}
