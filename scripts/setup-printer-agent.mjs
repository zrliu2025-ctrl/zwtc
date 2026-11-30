// Explicit local bootstrap: uses the workspace owner's existing authorization rules.
// No credential bypass is exposed over HTTP; run only as the local database owner.
import {readFile,writeFile,mkdir,chmod,access} from 'node:fs/promises';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
const args=process.argv.slice(2),index=args.indexOf('--workspace-id'),wid=index>=0?args[index+1]:null;
if(!wid||args.length!==2||index!==0)throw new Error('必须明确指定：node scripts/setup-printer-agent.mjs --workspace-id <频道 ID>');
const db=new SqliteDatabase(process.env.DATABASE_PATH||'.data/zhiwu.sqlite');await migrate(db);
try{
 const workspace=await db.prepare('SELECT * FROM workspaces WHERE id=?').bind(wid).first();if(!workspace)throw new Error('频道不存在');const owner=await db.prepare("SELECT * FROM principals WHERE id=? AND kind='human'").bind(workspace.owner_id).first();if(!owner)throw new Error('频道没有有效人类所有者');
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'});
 async function api(path,data){const r=await platform.fetch(new Request('http://127.0.0.1:4317'+path,{method:data?'POST':'GET',headers:{'x-zhiwu-client':'web',...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})}));const value=await r.json();if(!r.ok)throw new Error(value.error?.message||'本地初始化失败');return value;}
 const manifest=JSON.parse(await readFile(new URL('../examples/printer-agent.manifest.json',import.meta.url),'utf8'));
 let conversation=await db.prepare("SELECT * FROM conversations WHERE disbanded_at IS NULL AND workspace_id=? AND owner_id=? AND name='惠普打印机 · 联调' AND kind='group'").bind(wid,owner.id).first();
 if(!conversation)conversation=await api('/api/conversations',{workspace_id:wid,name:'惠普打印机 · 联调',members:[]});
 let agent=await db.prepare('SELECT * FROM agents WHERE workspace_id=? AND agent_key=?').bind(wid,manifest.agent_key).first();
 if(agent&&agent.owner_id!==owner.id)throw new Error('该 Agent 标识已由其他维护者使用');
 const tokenFile=process.env.ZW_AGENT_TOKEN_FILE||'.data/printer-agent.token';
 await mkdir('.data/printer-agent',{recursive:true,mode:0o700});
 if(!agent){try{await access(tokenFile);throw new Error('本地已有凭证文件但未匹配到目标 Agent，停止初始化以避免覆盖。');}catch(e){if(e.code!=='ENOENT')throw e;}const result=await api('/api/agents',{workspace_id:wid,manifest,scope:'groups',groups:[conversation.id]});await writeFile(tokenFile,result.token+'\n',{mode:0o600,flag:'wx'});agent=await db.prepare('SELECT * FROM agents WHERE id=?').bind(result.agent_id).first();}
 else{try{await access(tokenFile);}catch{throw new Error('Agent 已注册但本地凭证缺失，请由维护者从界面轮换凭证；此脚本不会静默轮换。');}}
 await chmod(tokenFile,0o600);
 const sharing=await api('/api/agents/'+agent.id+'/sharing');if(sharing.scope!=='groups'||!sharing.groups.includes(conversation.id))throw new Error('已有 Agent 的共享范围与联调群不一致，请从界面确认共享；脚本不自动扩大授权。');
 const member=await db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?').bind(conversation.id,agent.id).first();if(!member)await api('/api/conversations/'+conversation.id+'/members',{members:[agent.id]});
 let resource=await db.prepare("SELECT * FROM office_resources WHERE workspace_id=? AND agent_id=? AND name='办公室惠普打印机'").bind(wid,agent.id).first();
 if(!resource)resource=await api('/api/resources',{workspace_id:wid,name:'办公室惠普打印机',type:'打印机',description:'只读设备联调：实际设备未定位时显示未知，不代表打印机已上线。',location:'办公室局域网（待确认）',scope:'groups',groups:[conversation.id],agent_id:agent.id,capability_id:'printer.assist',responsible_id:owner.id});
 const result={workspace_id:wid,workspace_name:workspace.name,owner_name:owner.name,conversation_id:conversation.id,conversation_name:'惠普打印机 · 联调',agent_id:agent.id,agent_name:agent.name,resource_id:resource.id,read_only:true,printing_permitted:false};
 await writeFile('.data/printer-agent/setup.json',JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result,null,2));
}finally{db.close();}
