import {fail} from '../../core/util.mjs';
import {validate} from '../../core/contracts.mjs';
import {redactSecrets} from '../steward/responses.mjs';
import {mockCall} from './mock.mjs';

export function createGateway(env,invokeFunction){
 const mock=env.LLM_MOCK_MODE==='true';
 const key=env.LLM_API_KEY||env.MODEL_API_KEY, model=env.LLM_MODEL||env.MODEL_NAME;
 const base=env.LLM_BASE_URL||env.MODEL_BASE_URL;
 const actor=env.LLM_ACTOR_AUTHORIZATION||env.MODEL_ACTOR_AUTHORIZATION;
 const config={base_url:base,model_name:model,api_key:key,protocol:env.LLM_WIRE_API||env.MODEL_WIRE_API||'responses',deployment:'intranet',custom_headers:actor?{'x-openai-actor-authorization':actor}:{},runtime_config:{timeout_ms:60000}};
 return {mock,async call(name,schema,instructions,input,signal,override){
  let result;
  if(mock&&!override)result=mockCall(name,input);
  else{
   if(!override&&env.studioConfigError)fail(503,'STUDIO_MODEL_CONFIG',env.studioConfigError);
   if(!override&&(!base||!model||!key))fail(503,'STUDIO_MODEL_CONFIG','请管理员在服务端配置 LLM_BASE_URL、LLM_MODEL 和 LLM_API_KEY。离线联调可启用 LLM_MOCK_MODE=true。');
   try{result=await invokeFunction(override||config,{name,parameters:schema,instructions,input,signal});}
   catch(e){if(e.name==='AbortError')throw e;fail(502,'STUDIO_MODEL','模型服务暂时无法完成这一步。'+(e.suggestion||e.message||'请重试'));}
  }
  // Redact string values without modifying JSON escapes or schema keys.
  function clean(v){if(typeof v==='string')return redactSecrets(v);if(Array.isArray(v))return v.map(clean);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,val])=>[k,clean(val)]));return v;}
  result=clean(result);validate(schema,result,'模型返回的工作内容');return result;
 }};
}
