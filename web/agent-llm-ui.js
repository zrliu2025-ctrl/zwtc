import {presets,styles,applyPreset,composeSystemPrompt,buildManagedLlmPayload,newLlmDraft,sealCredentials} from './agent-llm-form.js';
export function managedSetup({esc,btn,icon,shell,sharingFields,api,render,openModal,refresh,getState}){
 const toggle=(action,key,text,selected)=>`<button type="button" data-action="${action}" data-key="${key}" aria-pressed="${selected}" class="${selected?'active':''}">${esc(text)}</button>`;
 function paint(m,modes){
  const d=m.llm,p=d.persona_config,r=d.runtime_config,advanced=p.mode==='advanced',edit=!!m.publishAgentId;
  function field(key,title,value,attrs='',tail=''){
   return `<div class="form-field"><label for="llm-${key}">${title}</label><div class="llm-row"><input id="llm-${key}" data-llm="${key}" value="${esc(value)}" ${attrs}>${tail}</div></div>`;
  }
  const area=(key,title,value,attrs='')=>`<div class="form-field"><label for="llm-${key}">${title}</label><textarea id="llm-${key}" data-llm="${key}" ${attrs}>${esc(value)}</textarea></div>`;
  const select=(key,title,opts)=>`<div class="form-field"><label for="llm-${key}">${title}</label><select id="llm-${key}" data-llm="${key}">${opts.map(([k,n])=>`<option value="${k}" ${d[key]===k?'selected':''}>${n}</option>`).join('')}</select></div>`;
  const flag=(key,label,checked)=>`<label class="llm-flag"><input id="llm-${key}" type="checkbox" data-llm="${key}" ${checked?'checked':''}>${label}</label>`;
  const num=(k,title,min,max,step=1)=>field(k,title,k==='timeout_ms'?r[k]/1000:r[k],`type="number" min="${min}" max="${max}" step="${step}"`);
  const steps=['模型连接','用途与能力',edit?'确认设置':'共享与启用'];
  let content='';
  if(m.step===0){
   const placeholder=d.deployment==='cloud'?'https://api.example.com/v1':'http://192.168.1.20:8000/v1';
   const res=m.probe;
   content=`${!edit?modes:''}<div class="setup-basic-grid">${select('deployment','接入来源',[['cloud','云端大模型 API'],['intranet','内网部署模型服务']])}${select('protocol','接口协议',[['chat_completions','Chat Completions · /chat/completions'],['responses','Responses · /responses']])}</div>
   ${field('base_url','Base URL',d.base_url,`placeholder="${placeholder}" type="url" spellcheck="false"`)}
   ${field('model_name','模型名称',d.model_name,'list="llm-model-options" placeholder="填写服务端使用的模型 ID"',btn(m.probing==='list'?'拉取中…':'拉取模型','llm-list',m.probing?'disabled':''))}<datalist id="llm-model-options">${(m.models||[]).map(v=>`<option value="${esc(v)}">`).join('')}</datalist>
   ${field('api_key','API Key'+(d.deployment==='intranet'?'（可选）':''),d.api_key,`type="${m.showKey?'text':'password'}" autocomplete="off" placeholder="${esc(d.api_key_hint?'已保存 '+d.api_key_hint+'，留空继续使用':'输入服务凭证')}"`, `<button type="button" class="icon-button" aria-label="${m.showKey?'隐藏密钥':'显示密钥'}" data-action="llm-key">${icon(m.showKey?'eyeoff':'eye')}</button>`)}
   ${advanced?`<h3>自定义 HTTP Header</h3>${d.has_custom_headers?`<p class="setup-small-note">${d.clear_headers?'保存时将清除原 Header':'已加密保存。添加新的 Header 将替换原配置。'}</p>${btn(d.clear_headers?'保留原 Header':'清除原 Header','llm-clear')}`:''}${d.headers.map((h,i)=>`<div class="llm-header">${field('headerKey-'+i,'名称',h.key)}${field('headerValue-'+i,'值',h.value,'type="password" autocomplete="off"')}${btn('移除','llm-remove',`data-index="${i}"`)}</div>`).join('')}${btn('添加 Header','llm-add')}`:''}
   <div class="llm-probe">${btn(m.probing==='probe'?'正在测试…':'测试连通','llm-probe',m.probing?'disabled':'')}${m.listNote?`<span role="status">${esc(m.listNote)}</span>`:''}</div><div id="llm-probe-result" aria-live="polite">${res?`<p class="llm-feedback ${res.ok?'good':'bad'}">${esc(res.ok?(res.saved?'已通过上次连通验证':`已连通 · HTTP ${res.status} · ${res.latency_ms} ms`): [res.error_message,res.suggestion].filter(Boolean).join('。'))}</p>`:''}</div>`;
  }else if(m.step===1){
   content=`<h3>定位</h3><div class="llm-choices">${Object.entries(presets).map(([k,v])=>toggle('llm-preset',k,v.name,p.preset===k)).join('')}</div>
   ${field('name','Agent 名称',d.name,`maxlength="32" placeholder="例如：项目纪要助手" ${edit?'readonly':''}`)}${field('description','一句话简介',d.description,'maxlength="2000"')}
   <h3>语言风格</h3><div class="llm-choices">${Object.entries(styles).map(([k,v])=>toggle('llm-style',k,v,p.style===k)).join('')}</div>
   ${area('extra_instructions','补充要求',p.extra_instructions,'maxlength="3000"')}<h3>可用能力</h3>${flag('history','读取本群讨论',d.history)}${flag('files','查阅本群文件与知识库',d.files)}${flag('write','允许生成文档与工作单',d.write)}`;
   if(advanced)content+=`<section class="llm-advanced"><h3>系统提示词</h3>${flag('custom_prompt','自定义精修',p.custom_prompt)}${area('system_prompt',p.custom_prompt?'自定义 System Prompt':'跟随定位与风格自动合成',p.custom_prompt?p.system_prompt:composeSystemPrompt(p),p.custom_prompt?'maxlength="8000"':'readonly')}${area('prompts','快捷示例（每行一条，最多三条）',p.prompts.join('\n'))}
   <h3>推理参数</h3><div class="setup-basic-grid">${num('temperature','Temperature',0,1.5,.05)}${num('max_tokens','最大输出 Token',64,16384)}${num('timeout_ms','超时（秒）',5,120)}${num('history_limit','历史消息条数',0,150)}${num('context_char_budget','参考资料字符预算',2000,60000)}</div>
   <h3>来源与成果</h3>${flag('require_citations','要求标注来源',r.require_citations)}${flag('inject_guard','防提示词注入与脱敏',r.inject_guard)}${flag('auto_save_long_output','长文自动保存为 Markdown 成果',r.auto_save_long_output)}
   <div class="setup-basic-grid">${field('agent_key','Agent 标识',d.agent_key,edit?'readonly':'')}${field('version','版本号',d.version)}</div></section>`;
  }else{
   content=`<div class="llm-review"><strong>${esc(d.name)}</strong><small>${esc(d.model_name)} · ${esc(presets[p.preset].name)} · ${esc(styles[p.style])}</small></div><p class="${m.probe?.ok?'setup-valid':'setup-small-note'}">${m.probe?.ok?'连接已验证':'当前配置尚未验证，建议先返回模型连接测试。'}</p>${edit?'':`<h3>谁可以使用</h3>${sharingFields(m,'llm')}`}`;
  }
  const busy=m.busy||m.loading,nav=`<nav class="setup-steps">${steps.map((v,i)=>`<span class="${i===m.step?'current':i<m.step?'complete':''}"><i>${i+1}</i>${v}</span>`).join('')}</nav>`;
  const body=nav+`<div class="setup-content llm-content"><fieldset class="setup-fieldset" ${busy?'disabled':''}><div class="llm-modes">${toggle('llm-mode','simple','简单设置',!advanced)}${toggle('llm-mode','advanced','详细设置',advanced)}</div>${content}</fieldset>${m.error?`<p class="form-error" role="alert">${esc(m.error)}</p>`:''}</div>`;
  return shell(edit?'配置模型与提示词':'注册 Agent',body,`<span class="setup-step-caption">${m.step+1} / 3</span>${btn(m.step?'上一步':'取消',m.step?'wizard-back':'close-modal',busy?'disabled':'')}${btn(busy?'处理中…':m.step<2?'下一步':edit?'保存设置':'注册并启用',m.step<2?'llm-next':'llm-save',busy||m.probing?'disabled':'',true)}`,true,'agent-setup-modal');
 }
 function input(el,change=false){
  const {ui}=getState(),m=ui.modal,k=el.dataset.llm;if(!k||!m?.llm)return false;
  const d=m.llm,p=d.persona_config,r=d.runtime_config,v=el.type==='checkbox'?el.checked:el.value;
  if(k.startsWith('header')){const [prop,index]=k.split('-');d.headers[index][prop==='headerKey'?'key':'value']=v;}
  else if(k in r)r[k]=el.type==='number'?(v===''?NaN:Number(v)*(k==='timeout_ms'?1000:1)):v;
  else if(k in p){if(k==='custom_prompt'&&v&&!p.system_prompt)p.system_prompt=composeSystemPrompt(p);p[k]=k==='prompts'?v.split('\n'):v;}
  else d[k]=v;
  if(k.startsWith('header')||['base_url','model_name','deployment','protocol','api_key'].includes(k)){
   m.probe=null;m.listNote='';m.requestId=(m.requestId||0)+1;m.probing='';
   if(k!=='model_name')m.models=[];
   document.querySelector('#llm-probe-result')?.replaceChildren();
  }
  if(k==='extra_instructions'&&!p.custom_prompt){const auto=document.querySelector('#llm-system_prompt');if(auto)auto.value=composeSystemPrompt(p);}
  if(change&&['deployment','protocol','custom_prompt'].includes(k))render();return true;
 }
 async function edit(a){
  const {ui}=getState();openModal('llm-loading',{});const current=ui.modal;
  try{
   const c=await api('/api/agents/'+a.id+'/model-config');if(ui.modal!==current)return;
   const tools=a.capabilities[0]?.data_tools||[];
   const d={...newLlmDraft(),...c,name:a.name,description:a.description,agent_key:a.key,version:a.version,history:tools.includes('conversation.read'),files:tools.includes('files.read'),write:tools.includes('files.create')};
   openModal('wizard',{llm:d,mode:'llm',step:0,publishAgentId:a.id,groups:[],scope:a.scope,probe:c.last_verified_at?{ok:true,saved:true}:null});
  }catch(e){if(ui.modal===current){current.error=e.message;render();}}
 }
 async function action(name,attrs){
  if(!name.startsWith('llm-'))return false;
  const {S,ui}=getState(),m=ui.modal,d=m?.llm;if(!d||m.busy)return true;
  m.error='';
  try{
   if(name==='llm-mode')d.persona_config.mode=attrs.key;
   else if(name==='llm-preset')applyPreset(d,attrs.key);
   else if(name==='llm-style')d.persona_config.style=attrs.key;
   else if(name==='llm-key')m.showKey=!m.showKey;
   else if(['llm-add','llm-remove','llm-clear'].includes(name)){
    if(name==='llm-add')d.headers.push({key:'',value:''});
    if(name==='llm-remove')d.headers.splice(Number(attrs.index),1);
    if(name==='llm-clear')d.clear_headers=!d.clear_headers;
    m.requestId=(m.requestId||0)+1;m.probe=null;m.probing='';m.listNote='';
   }else if(name==='llm-next'){
    if(m.step===0&&(!d.model_name.trim()||!d.base_url.trim()))throw Error('请填写服务地址和模型名称');
    if(m.step===1){m.busy=true;render();if(!d.name.trim())throw Error('请填写 Agent 名称');await api('/api/agents/validate',{method:'POST',body:{manifest:buildManagedLlmPayload(d).manifest}});}
    if(ui.modal!==m)return true;m.step++;ui.resetModalScroll=true;ui.focusModal=true;
   }else if(['llm-probe','llm-list'].includes(name)){
    const list=name==='llm-list';m.probing=list?'list':'probe';const seq=m.requestId=(m.requestId||0)+1;
    render();
    try{
     const config=await sealCredentials(buildManagedLlmPayload(d).llm_config,api);
     const result=await api('/api/agents/'+(list?'list-models':'test-model'),{method:'POST',body:{llm_config:config,agent_id:m.publishAgentId}});
     if(m.requestId!==seq||ui.modal!==m)return true;
     if(list){m.models=result.models;m.listNote=result.ok?`已获取 ${result.models.length} 个模型，可在模型名称中选择`:result.error_message;}else m.probe=result;
    }catch(e){if(m.requestId!==seq||ui.modal!==m)return true;if(list)m.listNote=e.message;else m.probe={ok:false,error_message:e.message};}
    finally{if(m.requestId===seq)m.probing='';}
   }else if(name==='llm-save'){
    if(!m.publishAgentId&&m.scope==='members'&&!m.member_ids?.length)throw Error('请选择至少一位频道成员');
    if(!m.publishAgentId&&m.scope==='groups'&&!m.groups?.length)throw Error('请选择至少一个群聊');
    m.busy=true;render();const payload=buildManagedLlmPayload(d);payload.llm_config=await sealCredentials(payload.llm_config,api);
    const editing=!!m.publishAgentId,result=await api(editing?'/api/agents/'+m.publishAgentId+'/model-config':'/api/agents',{method:'POST',body:{...payload,workspace_id:S.workspace.id,scope:m.scope,groups:m.scope==='groups'?m.groups:[],member_ids:m.scope==='members'?m.member_ids:[],updated_at:d.updated_at}});
    d.api_key='';d.headers=[];await refresh();openModal(editing?'agent':'llm-success',{agentId:editing?m.publishAgentId:result.agent_id});
   }
  }catch(e){m.error=e.message;}finally{if(name==='llm-next'||name==='llm-save')m.busy=false;if(ui.modal===m)render();}
  return true;
 }
 return {paint,input,action,edit};
}
