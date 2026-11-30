export const styles={concise:'简洁干练',rigorous:'专业严谨',warm:'温和亲切',deep:'深度剖析'};
export const presets={
 office:{name:'办公与总结',role:'整理讨论、提炼决策和行动项',style:'concise',temperature:0.4,history:true,files:false,write:true},
 research:{name:'科研与论文',role:'分析论文的方法、证据与局限',style:'rigorous',temperature:0.3,history:true,files:true,write:false},
 code:{name:'技术与代码',role:'解释代码、定位问题并提出可验证的改动',style:'rigorous',temperature:0.2,history:true,files:false,write:false},
 knowledge:{name:'知识问答',role:'依据授权资料回答问题并指出出处',style:'concise',temperature:0.2,history:false,files:true,write:false},
 custom:{name:'自由自定义',role:'按用户给出的目标提供协助',style:'warm',temperature:0.7,history:false,files:false,write:false}
};
export const runtimeDefaults={temperature:0.4,max_tokens:2048,timeout_ms:60000,history_limit:32,context_char_budget:18000,require_citations:false,inject_guard:true,auto_save_long_output:false};
export function composeSystemPrompt(p){return ['你的职责是'+(presets[p.preset]?.role||presets.custom.role)+'。','使用'+(styles[p.style]||styles.concise)+'的语言。',p.extra_instructions?.trim()].filter(Boolean).join('\n');}
export function newLlmDraft(){return {name:'',description:'',agent_key:'llm.'+crypto.randomUUID().slice(0,8),version:'1.0.0',deployment:'cloud',protocol:'chat_completions',base_url:'',model_name:'',api_key:'',headers:[],history:true,files:false,write:true,persona_config:{mode:'simple',preset:'office',style:'concise',extra_instructions:'',custom_prompt:false,system_prompt:'',prompts:[]},runtime_config:{...runtimeDefaults}};}
export function applyPreset(d,key){const p=presets[key];Object.assign(d,{history:p.history,files:p.files,write:p.write});Object.assign(d.persona_config,{preset:key,style:p.style});d.runtime_config.temperature=p.temperature;}
export function buildManagedLlmPayload(d){
 const headers=d.headers.filter(h=>h.key.trim()||h.value);
 if(headers.some(h=>!h.key.trim()||!h.value))throw Error('请补全自定义 Header 的名称和值');
 if(new Set(headers.map(h=>h.key.trim().toLowerCase())).size!==headers.length)throw Error('自定义 Header 名称不能重复');
 const p={...d.persona_config,prompts:d.persona_config.prompts.map(v=>v.trim()).filter(Boolean)};p.system_prompt=p.custom_prompt?p.system_prompt:composeSystemPrompt(p);
 const tools=[...(d.history?['conversation.read']:[]),...(d.files?['files.search','files.read','knowledge.search']:[]),...(d.write?['files.create','work_items.create']:[])];
 const manifest={schema_version:'1.0',agent_key:d.agent_key,name:d.name.trim(),description:d.description.trim(),version:d.version,metadata:{category:'model',icon:'agents'},capabilities:[{id:'llm.respond',name:'模型对话',effect:d.write?'artifact_write':'read',data_tools:tools,input_schema:{type:'object',properties:{text:{type:'string',minLength:1,maxLength:16000}},required:['text'],additionalProperties:false},output_schema:{type:'object',properties:{content:{type:'string'},message:{type:'string'},sources:{type:'array'},artifacts:{type:'array'},work_items:{type:'array'}},required:['content','message']}}]};
 return {manifest,llm_config:{deployment:d.deployment,protocol:d.protocol,base_url:d.base_url.trim(),model_name:d.model_name.trim(),api_key:d.api_key,custom_headers:headers.length?Object.fromEntries(headers.map(h=>[h.key.trim(),h.value])):(d.clear_headers?{}:undefined),persona_config:p,runtime_config:{...d.runtime_config}}};
}
export async function sealCredentials(config,api){
 const {api_key,custom_headers,...rest}=config;
 if(!api_key&&custom_headers===undefined)return rest;
 if(!globalThis.crypto?.subtle)throw Error('请输入安全的 HTTPS 或 localhost 地址以配置凭证');
 const {jwk}=await api('/api/agents/model-public-key'),subtle=crypto.subtle;
 const rsa=await subtle.importKey('jwk',jwk,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
 const key=await subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']),iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=new TextEncoder().encode(JSON.stringify({api_key,custom_headers}));
 const b64=b=>btoa(Array.from(new Uint8Array(b),v=>String.fromCharCode(v)).join(''));
 return {...rest,secret_box:{key:b64(await subtle.encrypt({name:'RSA-OAEP'},rsa,await subtle.exportKey('raw',key))),data:b64(await subtle.encrypt({name:'AES-GCM',iv},key,bytes)),iv:b64(iv)}};
}
