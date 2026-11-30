import {readFile,writeFile,mkdir,rename,chmod} from 'node:fs/promises';
import {dirname} from 'node:path';
import {parseEnv} from 'node:util';

export async function writePrivateJson(file,value){
 await mkdir(dirname(file),{recursive:true,mode:0o700});
 const temp=file+'.'+crypto.randomUUID()+'.tmp';
 await writeFile(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});
 await rename(temp,file);await chmod(file,0o600);
}
export async function loadStewardConfig(env=process.env){
 let shared={};
 if(env.STEWARD_MODEL_CONFIG)shared=parseEnv(await readFile(env.STEWARD_MODEL_CONFIG,'utf8'));
 const modelValue=name=>env[name]??shared[name];
 const baseUrl=modelValue('MODEL_BASE_URL'),model=modelValue('MODEL_NAME');
 if(!baseUrl||!model)throw new Error('请配置系统管家的 MODEL_BASE_URL 和 MODEL_NAME，或指定已有的 STEWARD_MODEL_CONFIG');
 const wire=modelValue('MODEL_WIRE_API')||'responses';
 if(wire!=='responses')throw new Error('当前系统管家使用 Responses 接口，请将 MODEL_WIRE_API 设置为 responses');
 const seconds=Number(env.STEWARD_HEARTBEAT_SECONDS)||30;
 return {platformUrl:env.ZW_PLATFORM_URL||'http://127.0.0.1:4317',tokenFile:env.ZW_AGENT_TOKEN_FILE||'.data/steward-agent.token',setupFile:env.STEWARD_SETUP_FILE||'.data/steward-agent/setup.json',databasePath:env.DATABASE_PATH||'.data/zhiwu.sqlite',stateDirectory:env.STEWARD_STATE_DIR||'.data/steward-agent',heartbeatSeconds:Math.max(15,Math.min(120,seconds)),model:{baseUrl,model,apiKey:modelValue('MODEL_API_KEY')||'',actorAuthorization:modelValue('MODEL_ACTOR_AUTHORIZATION')||'',timeoutMs:Math.max(5000,Math.min(120000,Number(modelValue('MODEL_TIMEOUT_MS'))||60000)),stream:modelValue('MODEL_STREAM')==='true',reasoningEffort:modelValue('MODEL_REASONING_EFFORT')||''}};
}
