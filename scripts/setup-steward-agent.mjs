// Explicit local operator bootstrap through the existing platform services.
import {readFile,writeFile,mkdir,chmod,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';
import {createPlatform} from '../core/platform.mjs';
import {loadStewardConfig,writePrivateJson} from '../extensions/steward/config.mjs';

const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--workspace-id')throw new Error('用法：node scripts/setup-steward-agent.mjs --workspace-id <频道 ID>');
let modelSource=process.env.STEWARD_MODEL_CONFIG;
if(!modelSource&&!process.env.MODEL_BASE_URL){try{await access('.data/printer-agent.env');modelSource='.data/printer-agent.env';}catch{}}
const config=await loadStewardConfig({...process.env,...(modelSource?{STEWARD_MODEL_CONFIG:modelSource}:{})});
const db=new SqliteDatabase(config.databasePath);await migrate(db);
try{
 const workspace=await db.prepare('SELECT * FROM workspaces WHERE id=?').bind(args[1]).first();
 if(!workspace)throw new Error('指定频道不存在');
 const owner=await db.prepare("SELECT * FROM principals WHERE id=? AND kind='human'").bind(workspace.owner_id).first();
 if(!owner)throw new Error('频道没有有效所有者');
 const manifest=JSON.parse(await readFile(new URL('../examples/system-steward.manifest.json',import.meta.url),'utf8'));
 let agent=await db.prepare('SELECT * FROM agents WHERE workspace_id=? AND agent_key=?').bind(workspace.id,manifest.agent_key).first();
 if(agent&&agent.owner_id!==owner.id)throw new Error('系统管家标识由其他维护者持有');
 if(agent){const secret=String(await readFile(config.tokenFile,'utf8')).trim();if(createHash('sha256').update(secret).digest('hex')!==agent.token_hash)throw new Error('本地凭证与系统管家不匹配，不会自动轮换。');}
 else{try{await access(config.tokenFile);throw new Error('凭证文件已存在但目标 Agent 不匹配，不会覆盖。');}catch(error){if(error.code!=='ENOENT')throw error;}}
 const platform=createPlatform({db,authenticateUser:async()=>owner,authMode:'local'});
 async function api(path,body){const response=await platform.fetch(new Request('http://127.0.0.1:4317'+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));const value=await response.json();if(!response.ok)throw new Error(value.error?.message||'初始化失败');return value;}
 let conversation=await db.prepare("SELECT * FROM conversations WHERE disbanded_at IS NULL AND workspace_id=? AND owner_id=? AND kind='group' AND name='系统管家 · 服务台'").bind(workspace.id,owner.id).first();
 if(!conversation)conversation=await api('/api/conversations',{workspace_id:workspace.id,name:'系统管家 · 服务台',members:[]});
 await mkdir(config.stateDirectory,{recursive:true,mode:0o700});
 if(!agent){const registered=await api('/api/agents',{workspace_id:workspace.id,manifest,scope:'team'});await writeFile(config.tokenFile,registered.token+'\n',{mode:0o600,flag:'wx'});agent=await db.prepare('SELECT * FROM agents WHERE id=?').bind(registered.agent_id).first();}
 if(agent.version!==manifest.version){await api('/api/agents/'+agent.id+'/versions',{manifest});agent=await db.prepare('SELECT * FROM agents WHERE id=?').bind(agent.id).first();}
 const member=await db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id=? AND principal_id=?').bind(conversation.id,agent.id).first();
 if(!member)await api('/api/conversations/'+conversation.id+'/members',{members:[agent.id]});
 await chmod(config.tokenFile,0o600);
 const result={workspace_id:workspace.id,workspace_name:workspace.name,owner_name:owner.name,agent_id:agent.id,agent_name:agent.name,conversation_id:conversation.id,conversation_name:'系统管家 · 服务台',scope:agent.scope,model:config.model.model,read_only:!manifest.capabilities.some(c=>c.platform_actions?.length),version:agent.version};
 await writePrivateJson(config.setupFile,result);
 const envFile='.data/steward-agent.env';
 try{await access(envFile);}catch(error){if(error.code!=='ENOENT')throw error;const lines=[`ZW_PLATFORM_URL=${config.platformUrl}`,`ZW_AGENT_TOKEN_FILE=${config.tokenFile}`,`STEWARD_SETUP_FILE=${config.setupFile}`,`DATABASE_PATH=${config.databasePath}`,`STEWARD_STATE_DIR=${config.stateDirectory}`,'MODEL_TIMEOUT_MS=60000'];if(modelSource)lines.push('STEWARD_MODEL_CONFIG='+modelSource);else for(const [key,value]of Object.entries({MODEL_BASE_URL:config.model.baseUrl,MODEL_NAME:config.model.model,MODEL_API_KEY:config.model.apiKey,MODEL_ACTOR_AUTHORIZATION:config.model.actorAuthorization,MODEL_WIRE_API:'responses'}))lines.push(key+'='+JSON.stringify(value));await writeFile(envFile,lines.join('\n')+'\n',{mode:0o600,flag:'wx'});}
 console.log(JSON.stringify(result,null,2));
}finally{db.close();}
