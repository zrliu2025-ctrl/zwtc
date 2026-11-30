import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {loadStewardConfig} from '../steward/config.mjs';
export async function loadOfficeTeamConfig(env=process.env,{paperReader=false}={}){
 const shared=parseEnv(await readFile(env.OFFICE_MODEL_CONFIG||'.data/steward-agent.env','utf8'));
 const config=await loadStewardConfig({...shared,...env});
 if(!/^gpt-?6(?:[.\-]|$)/i.test(config.model.model))throw new Error('办公团队要求使用 GPT‑6 系列；请明确设置 MODEL_NAME，禁止回退 GPT‑5.5');
 if(paperReader){
  // A full illustrated report can outlive the office chat timeout.
  const budget=Number(env.PAPER_MODEL_TIMEOUT_MS)||240000;
  config.model={...config.model,timeoutMs:Math.max(10000,Math.min(budget,600000))};
 }
 const stateDirectory=paperReader?(env.PAPER_STATE_DIR||'.data/paper-reader'):(env.OFFICE_TEAM_STATE_DIR||'.data/office-team');
 return {platformUrl:env.ZW_PLATFORM_URL||config.platformUrl,databasePath:env.DATABASE_PATH||config.databasePath,stateDirectory,setupFile:(paperReader?env.PAPER_SETUP_FILE:env.OFFICE_TEAM_SETUP_FILE)||stateDirectory+'/setup.json',model:config.model};
}
