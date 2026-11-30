// Local, owner-only real-model acceptance; keeps the group and artifacts for review.
import {readFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {SqliteDatabase} from '../server/sqlite.mjs';
import {localFileStore} from '../server/file-store.mjs';
import {createPlatform} from '../core/platform.mjs';
import {loadOfficeTeamConfig} from '../extensions/office-team/config.mjs';
import {writePrivateJson} from '../extensions/steward/config.mjs';
const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/verify-office-team.mjs --workspace-id <频道 ID>');
const config=await loadOfficeTeamConfig(),setup=JSON.parse(await readFile(config.setupFile,'utf8'));
if(setup.workspace_id!==args[1]||!setup.steward_agent_id)throw new Error('验收需要指定正确频道并已安装系统管家');
const db=new SqliteDatabase(config.databasePath);
try{
 const owner=await db.prepare('SELECT * FROM principals WHERE id=?').bind(setup.owner_id).first();
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local',fileStore:localFileStore(join(dirname(config.databasePath),'files'))});
 async function api(path,data){const form=data instanceof FormData,r=await platform.fetch(new Request(config.platformUrl+path,{method:data?'POST':'GET',headers:{'x-zhiwu-client':'web',...(!form?{'content-type':'application/json'}:{})},...(data?{body:form?data:JSON.stringify(data)}:{})})),v=await r.json();if(!r.ok)throw new Error(v.error?.message||'提交失败');return v;}
 const suffix=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replaceAll('/','-'),group=await api('/api/conversations',{workspace_id:setup.workspace_id,name:'办公四 Agent 验收 '+suffix,members:[setup.steward_agent_id,...setup.agents.map(a=>a.id)]});
 const notes=['【验收示例讨论】本次拟建设实验室设备借用登记流程，先整理方案，再由负责人确认；尚未指定实际负责人和截止时间。','【验收示例讨论】希望登记设备名称、借用人和归还时间；本次仅验证平台内文字、资料和工作单协作。'];
 for(const text of notes)await api('/api/conversations/'+group.id+'/messages',{client_id:crypto.randomUUID(),text});
 const form=new FormData();form.append('file',new Blob(['智物办公室协作试行规则（本地验收样例，非正式制度）\n设备借用需要登记设备名称、借用人和预计归还时间。\n申请提交后，需要由负责人确认；归还时登记实际归还时间。\n样例仅用于平台功能测试。']),'设备借用流程-验收样例.md');form.append('metadata',JSON.stringify({workspace_id:setup.workspace_id,scope:'groups',groups:[group.id]}));const file=await api('/api/files',form);
 const knowledge=setup.agents.find(a=>a.key==='office.knowledge');const index=await api('/api/conversations/'+group.id+'/messages',{client_id:crypto.randomUUID(),text:'@知识库助手 请将本次验收样例文件纳入当前群知识库。',file_ids:[file.id],calls:[{agent_id:knowledge.id,capability_id:'knowledge.index',input:{text:'请将文件纳入当前群知识库',file_ids:[file.id]}}]});
 async function waitTask(tid,timeout=300000){let task,last='';const end=Date.now()+timeout;while(Date.now()<end){task=await db.prepare('SELECT * FROM tasks WHERE id=?').bind(tid).first();if(task.status!==last){console.log(tid+'：'+task.status);last=task.status;}if(['completed','failed','canceled','waiting_input'].includes(task.status))return task;await new Promise(r=>setTimeout(r,1000));}return task;}
 const indexed=await waitTask(index.task_ids[0],30000);if(indexed.status!=='completed')throw new Error('知识样例纳入失败：'+(indexed.error||indexed.status));
 const prompt='请直接在当前群分派四个协作任务，每个 Agent 一个任务：1. 让群聊秘书总结本群关于设备借用登记的讨论、决定与待确认事项；2. 让文档助手根据本群讨论起草一份设备借用登记方案并保存文档；3. 让知识库助手依据本群知识库回答“设备借用需要登记哪些信息”；4. 让项目督办创建一个名为“设备借用登记方案验收”的专题工作单，目标是确认登记方案，验收要求包含登记信息完整、负责人确认。请调用 project.create 能力创建工作单，之后汇总四项任务的实际结果。';
 const sent=await api('/api/conversations/'+group.id+'/messages',{client_id:crypto.randomUUID(),text:'@系统管家 '+prompt,calls:[{agent_id:setup.steward_agent_id,capability_id:'steward.assist',input:{text:prompt}}]});
 const parent=await waitTask(sent.task_ids[0]),children=(await db.prepare('SELECT c.id,c.agent_id,c.capability_id,c.status,c.error,c.output FROM delegated_task_links l JOIN tasks c ON c.id=l.child_task_id WHERE l.parent_task_id=? ORDER BY c.created_at').bind(parent.id).all()).results.map(c=>({...c,output:c.output?JSON.parse(c.output):null}));
 const document=children.find(c=>c.capability_id==='document.compose'),project=children.find(c=>c.capability_id==='project.create'),artifact=document?.output?.artifacts?.[0],workId=project?.output?.work_items?.[0]?.id;
 const savedFile=artifact?await db.prepare('SELECT id,name,scope,source_task_id FROM office_files WHERE id=?').bind(artifact.id).first():null,work=workId?await db.prepare('SELECT id,title,status,assignee_id,acceptance FROM work_items WHERE id=?').bind(workId).first():null;
 const resultMessages=(await db.prepare("SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND kind='task_output'").bind(group.id).first()).n;
 const report={at:new Date().toISOString(),real_api:true,model:config.model.model,group_id:group.id,group_name:'办公四 Agent 验收 '+suffix,parent_task_id:parent.id,parent_status:parent.status,error:parent.error,waiting:parent.waiting?JSON.parse(parent.waiting):null,children,source_file_id:file.id,generated_file:savedFile,work_item:work?{...work,acceptance:JSON.parse(work.acceptance)}:null,result_messages:resultMessages};
 await writePrivateJson(join(config.stateDirectory,'verification.json'),report);
 console.log(JSON.stringify({...report,children:children.map(({output,...c})=>({...c,model:output?.model,sources:output?.sources?.length||0,artifacts:output?.artifacts?.length||0,work_items:output?.work_items?.length||0}))},null,2));
 if(parent.status!=='completed'||children.length!==4||new Set(children.map(c=>c.agent_id)).size!==4||children.some(c=>c.status!=='completed'||!/^gpt-?6/.test(c.output?.model||''))||!savedFile||savedFile.scope!=='groups'||!work||work.status!=='open'||JSON.parse(work.acceptance).some(a=>a.checked)||resultMessages<5)throw new Error('真实办公团队验收未通过，请查看本地报告');
}finally{db.close();}
