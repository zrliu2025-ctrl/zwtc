// Explicit local operator setup; no browser credential or public impersonation endpoint.
import {readFile,writeFile,mkdir,chmod,access} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
import {writePrivateJson} from '../extensions/steward/config.mjs';
import {loadOfficeTeamConfig} from '../extensions/office-team/config.mjs';
import {officeTeamManifests} from '../extensions/office-team/manifests.mjs';
import {paperReaderManifest} from '../extensions/paper-reader/manifest.mjs';
const args=process.argv.slice(2),paperReader=args[0]==='--paper-reader';if(paperReader)args.shift();
const groupName=paperReader?'论文阅读室':'办公室 Agent · 协作室';
if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/setup-office-team.mjs --workspace-id <频道 ID>');
const config=await loadOfficeTeamConfig(process.env,{paperReader}),db=new SqliteDatabase(config.databasePath);await migrate(db);
try{
 const workspace=db.sqlite.prepare('SELECT * FROM workspaces WHERE id=?').get(args[1]);if(!workspace)throw new Error('指定频道不存在');
 const owner=db.sqlite.prepare("SELECT * FROM principals WHERE id=? AND kind='human'").get(workspace.owner_id);if(!owner)throw new Error('频道所有者无效');
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'});
 async function api(path,body){const response=await platform.fetch(new Request('http://127.0.0.1:4317'+path,{method:'POST',headers:{'x-zhiwu-client':'web','content-type':'application/json'},body:JSON.stringify(body)})),value=await response.json();if(!response.ok)throw new Error(value.error?.message||'初始化失败');return value;}
 await mkdir(join(config.stateDirectory,'tokens'),{recursive:true,mode:0o700});
 let group=db.sqlite.prepare("SELECT * FROM conversations WHERE disbanded_at IS NULL AND workspace_id=? AND owner_id=? AND name=? AND kind='group'").get(workspace.id,owner.id,groupName);
 if(!group)group=await api('/api/conversations',{workspace_id:workspace.id,name:groupName,members:[]});
 const registered=[];
 for(const manifest of (paperReader?[paperReaderManifest]:officeTeamManifests)){
  let a=db.sqlite.prepare('SELECT * FROM agents WHERE workspace_id=? AND agent_key=?').get(workspace.id,manifest.agent_key);const tokenFile=join(config.stateDirectory,'tokens',manifest.agent_key+'.token');
  if(a){if(a.owner_id!==owner.id)throw new Error(manifest.name+' 已由其他维护者持有');const secret=String(await readFile(tokenFile,'utf8')).trim();if(createHash('sha256').update(secret).digest('hex')!==a.token_hash)throw new Error(manifest.name+' 本地凭证不匹配，不自动轮换');if(a.version!==manifest.version)await api('/api/agents/'+a.id+'/versions',{manifest});}
  else{try{await access(tokenFile);throw new Error('凭证文件已存在且不匹配，不覆盖');}catch(e){if(e.code!=='ENOENT')throw e;}const created=await api('/api/agents',{workspace_id:workspace.id,manifest,scope:'team'});await writeFile(tokenFile,created.token+'\n',{mode:0o600,flag:'wx'});a=db.sqlite.prepare('SELECT * FROM agents WHERE id=?').get(created.agent_id);}
  await chmod(tokenFile,0o600);await api('/api/conversations/'+group.id+'/members',{members:[a.id]});registered.push({id:a.id,name:manifest.name,key:manifest.agent_key,token_file:tokenFile,version:manifest.version});
 }
 const steward=db.sqlite.prepare("SELECT id FROM agents WHERE workspace_id=? AND agent_key='system.steward' AND scope='team' AND enabled=1").get(workspace.id);if(steward)await api('/api/conversations/'+group.id+'/members',{members:[steward.id]});
 const result={workspace_id:workspace.id,workspace_name:workspace.name,owner_id:owner.id,owner_name:owner.name,conversation_id:group.id,conversation_name:groupName,steward_agent_id:steward?.id||null,model:config.model.model,agents:registered};await writePrivateJson(config.setupFile,result);
 const envFile='.data/office-team.env';try{await access(envFile);}catch(e){if(e.code!=='ENOENT')throw e;await writeFile(envFile,'OFFICE_MODEL_CONFIG=.data/steward-agent.env\nMODEL_NAME='+config.model.model+'\nZW_PLATFORM_URL='+config.platformUrl+'\nDATABASE_PATH='+config.databasePath+'\n',{mode:0o600,flag:'wx'});}
 console.log(JSON.stringify({...result,agents:registered.map(({token_file,...a})=>a)},null,2));
}finally{db.close();}
