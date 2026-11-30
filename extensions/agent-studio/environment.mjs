import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';

// The single file is chosen by the operator. Agents and browser clients cannot set it.
export function studioEnvironment(env){
 const file=env.LLM_CONFIG_FILE||env.STEWARD_MODEL_CONFIG;
 if(!file)return env;
 try{return {...parseEnv(readFileSync(file,'utf8')),...env};}
 catch{return {...env,studioConfigError:'工坊模型配置文件无法读取，请管理员核对 LLM_CONFIG_FILE。'};}
}
