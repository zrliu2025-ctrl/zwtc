// Explicit local smoke test in the installed reading room. Give it a PDF intended for that room.
import {readFile} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {SqliteDatabase} from '../server/sqlite.mjs';
import {localFileStore} from '../server/file-store.mjs';
import {createPlatform} from '../core/platform.mjs';
import {loadOfficeTeamConfig} from '../extensions/office-team/config.mjs';
const [flag,path]=process.argv.slice(2);
if(!['--pdf','--file-id'].includes(flag)||!path)throw new Error('用法：node scripts/verify-paper-reader.mjs --pdf <论文 PDF>');
const config=await loadOfficeTeamConfig(process.env,{paperReader:true}),setup=JSON.parse(await readFile(config.setupFile,'utf8')),db=new SqliteDatabase(config.databasePath);
try{
 const account=await db.prepare('SELECT * FROM principals WHERE id=?').bind(setup.owner_id).first();
 const platform=createPlatform({db,authenticateUser:async()=>account,authMode:'local',fileStore:localFileStore(join(dirname(config.databasePath),'files'))});
 async function api(path,body){
  const form=body instanceof FormData;
  const r=await platform.fetch(new Request(config.platformUrl+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web',...(!form?{'content-type':'application/json'}:{})},body:form?body:JSON.stringify(body)}));
  if(!r.ok)throw new Error((await r.json()).error?.message||'请求失败');return r;
 }
 let file;if(flag==='--file-id'){file={id:path};}else{const form=new FormData();form.append('file',new Blob([await readFile(path)],{type:'application/pdf'}),basename(path));form.append('metadata',JSON.stringify({workspace_id:setup.workspace_id,scope:'groups',groups:[setup.conversation_id]}));
 file=await (await api('/api/files',form)).json();}
 const text='请完整精读这篇论文，讲解模型结构、主要实验与局限，生成中文 PDF。';
 const sent=await (await api('/api/conversations/'+setup.conversation_id+'/messages',{text:'@论文阅读小助手 '+text,client_id:crypto.randomUUID(),file_ids:[file.id],calls:[{agent_id:setup.agents[0].id,capability_id:'paper.read',input:{text}}]})).json();
 const tid=sent.task_ids[0];console.log('阅读任务 '+tid);let last='';
 for(let i=0;i<360;i++){const task=await (await api('/api/tasks/'+tid)).json(),state=task.progress?.message||task.status;
  if(state!==last){console.log(state);last=state;}
  if(task.status==='failed'||task.status==='canceled')throw new Error(task.error||task.status);
  if(task.status==='completed'){
   const id=task.output.artifacts[0].id,r=await api('/api/files/'+id+'/content'),bytes=Buffer.from(await r.arrayBuffer());
   if(r.headers.get('content-type')!=='application/pdf'||!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error('成果未通过文件下载校验');
   console.log(JSON.stringify({task:tid,file:id,name:task.output.artifacts[0].name,model:task.output.model,bytes:bytes.length}));break;
  }
  if(i===359)throw new Error('等待论文任务超时');await delay(1000);
 }
}finally{db.close();}
