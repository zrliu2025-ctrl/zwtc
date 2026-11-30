import {sealCredentials} from './agent-llm-form.js';


export function serviceAddress(raw,presets){
 const value=String(raw||'').trim();
 if(!value)throw Error('请先粘贴服务地址。');
 let u;
 try{
  if(value.includes('://'))u=new URL(value);
  else{const host=new URL('https://'+value).host,preset=presets.find(p=>new URL(p.url).host===host);u=new URL((preset?new URL(preset.url).protocol:'https:')+'//'+value);}
 }catch{throw Error('请填写完整的服务地址。');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash)throw Error('地址须使用 HTTP 或 HTTPS，令牌请单独填写。');
 const params=[...u.searchParams];
 if(params.length>1||params.some(([k])=>!['q','query','text','search','keyword'].includes(k)))throw Error('请粘贴不含凭证的查询地址，可使用单个查询参数 q、query、text、search 或 keyword。');
 const endpoint=u.origin+u.pathname.replace(/\/+$/,'');
 const preset=[...presets].sort((a,b)=>b.url.length-a.url.length).find(p=>endpoint===p.url||endpoint.startsWith(p.url+'/'));
 let base=preset?.url||u.origin, path=endpoint.slice(base.length);
 if(preset?.adapter==='windows-printer'&&path==='/v1/commands'){
  if(params.length)throw Error('请粘贴不带查询参数的打印机指令地址。');
  path=preset.path||'/v1/printer/status';
 }
 if(path.endsWith('/openapi.json')){base+=path.slice(0,-'/openapi.json'.length);path='';}
 return {url:base,path:path||preset?.path||(params.length?'/':''),param:params[0]?.[0]||'',sample:params[0]?.[1]||'',name:preset?.name||u.hostname.slice(0,27)+' 服务'};
}

export function serviceApiUI({api,btn,shell,esc,openModal,render,refresh,getState}){
 const base='/api/service-agents/';
 const isCurrent=m=>getState().ui.modal===m;
 async function open(id){
  const {S}=getState();openModal('service-api',{id,wid:S.workspace.id,busy:true,presets:[],operations:[],preview:null,param:''});
  const m=getState().ui.modal;
  try{
   const {presets}=await api(base+'presets?workspace_id='+encodeURIComponent(m.wid));m.presets=presets;
   if(id){
    const saved=await api(base+id);Object.assign(m,{name:saved.name,url:saved.url,path:saved.path,param:saved.query_param,key:'',hasToken:saved.has_token,revision:saved.verified_at});
   }else Object.assign(m,{address:'',choice:'',key:'',alias:''});
  }catch(e){m.error=e.message;}
  finally{m.busy=false;if(isCurrent(m))render();}
 }
 const field=(name,title,value,type='text',extra='')=>`<label class="form-field" for="svc-${name}">${title}<input id="svc-${name}" data-service-field="${name}" type="${type}" value="${esc(value||'')}" ${extra}></label>`;

 function quickView(m){
  const disabled=m.busy?'disabled':'';
  const choices=m.operations.length>1?`<label class="form-field">选择要接入的查询<select id="svc-choice" data-service-field="choice"><option value="">选择接口</option>${m.operations.map((o,i)=>`<option value="${i}" ${m.choice===String(i)?'selected':''}>${esc(o.label)} · ${esc(o.path)}</option>`).join('')}</select></label>`:'';
  const body=`<div class="svc-quick-intro"><img src="/brand/system-icons/system-network@2x.png" alt=""><p>粘贴只读服务接口，连接成功后即可在对话中 @ 它。</p></div><fieldset class="setup-fieldset svc-fields" ${disabled}>
   ${field('address','服务地址',m.address,'text','autofocus spellcheck="false" placeholder="https://service.example.com/status"')}
   ${m.presets.length?`<div class="svc-presets">${m.presets.map((p,i)=>btn(esc(p.name),'svc-use-address',`data-index="${i}"`)).join('')}</div>`:''}
   ${choices}${m.needSample?field('example','测试查询',m.example,'text','placeholder="输入一条用于验证的查询"'):''}
   <details id="svc-options" ${m.showOptions?'open':''}><summary>名称与访问令牌（可选）</summary>${field('alias','Agent 名称',m.alias,'text','maxlength="32" placeholder="留空使用服务名称"')}${field('key','Bearer Token',m.key,'password','autocomplete="off" placeholder="需要身份验证时填写"')}</details>
   </fieldset>${m.error?`<p role="alert" class="form-error">${esc(m.error)}</p>`:''}${m.note?`<p role="status" class="svc-note">${esc(m.note)}</p>`:''}`;
  return shell('接入已有服务',body,btn(m.busy?'正在连接…':'验证并接入','svc-quick',disabled,true));
 }
 async function quickConnect(m){
  const dest=serviceAddress(m.address,m.presets);
  const call=async(route,extra={})=>{
   const config=await sealCredentials({workspace_id:m.wid,url:dest.url,api_key:m.key||'',...extra},api);
   return api(base+route,{method:'POST',body:config});
  };
  let path=dest.path,param=dest.param,sample=m.example?.trim()||dest.sample;
  if(!path){
   if(!m.operations.length)m.operations=(await call('discover')).operations;
   if(!isCurrent(m))return;
   const op=m.operations.length===1?m.operations[0]:m.choice!==''?m.operations[Number(m.choice)]:null;
   if(m.operations.length&&!op){m.note='服务提供多个查询，请选择要接入的接口。';return;}
   if(!op&&/\/openapi\.json(?:[?#]|$)/.test(m.address))throw Error('该文档没有可接入的只读接口，请粘贴具体的查询地址。');
   path=op?.path||'/';param=op?.query_param||'';
  }
  if(param&&!sample){m.needSample=true;m.note='这个接口需要查询内容，请填写一条例子再验证。';return;}
  const name=m.alias?.trim()||dest.name;
  const done=await call('connect',{path,query_param:param,sample,name});
  if(!isCurrent(m))return;
  Object.assign(m,{done:done.agent_id,name,key:''});await refresh();
 }

 function paint(m){
  const disabled=m.busy?'disabled':'';
  if(m.done)return shell('服务已接入',`<p><strong>${esc(m.name)}</strong> 已就绪。单聊或在群里 @ 它，都可查询已绑定的接口。</p>`,btn('加入群聊','join-agent',`data-id="${esc(m.done)}"`)+btn('单独查询','dm-agent',`data-id="${esc(m.done)}"`,true));
  if(!m.id)return quickView(m);
  const preset=m.presets.find(p=>p.url===m.url&&p.path===m.path);
  const selected=m.operations.findIndex(op=>op.path===m.path&&op.query_param===m.param);
  const body=`<fieldset class="setup-fieldset svc-fields" ${disabled}>
   ${field('name','Agent 名称',m.name,'text',m.id?'readonly':'maxlength="32" placeholder="例如：打印助手"')}
   ${field('url','服务地址',m.url,'text','spellcheck="false" placeholder="https://service.example.com"')}
   ${field('key','Bearer Token',m.key,'password',`autocomplete="off" maxlength="4096" placeholder="${m.hasToken?'已保存，留空可继续使用':'由服务提供方签发，无鉴权可留空'}"`)}
   ${m.hasToken?'<label class="svc-inline"><input type="checkbox" data-service-field="clear" '+(m.clear?'checked':'')+'>清除已保存的令牌</label>':''}
   <div class="svc-discover">${btn('读取接口列表','svc-discover',disabled)}<span>使用服务文档中的只读 GET 接口</span></div>
   ${m.operations.length?`<label class="form-field" for="svc-operations">选择查询接口<select id="svc-operations" data-service-field="operation"><option value="-1">手动指定路径</option>${m.operations.map((o,i)=>`<option value="${i}" ${i===selected?'selected':''}>${esc(o.label)} · ${esc(o.path)}</option>`).join('')}</select></label>`:''}
   ${field('path','查询路径',m.path,'text','spellcheck="false" placeholder="如 /status，以服务文档为准"')}
   ${preset?.queries?.length?`<p class="svc-note svc-extra-queries">还可按提问查询：${preset.queries.map(rule=>esc(rule.name)).join('、')}</p>`:''}
   ${m.param?field('sample','测试查询内容',m.sample,'text','maxlength="2000" placeholder="群聊调用时会使用 @ 后面的文字"'):''}
   </fieldset>${m.note?`<p role="status" class="svc-note">${esc(m.note)}</p>`:''}
   ${m.error?`<p role="alert" class="form-error">${esc(m.error)}</p>`:''}
   ${m.preview!==null?`<div class="svc-result"><strong>查询成功</strong><pre>${esc(m.preview)}</pre></div>`:''}`;
  return shell(m.id?'服务连接':'接入服务接口',body,btn('测试查询','svc-verify',disabled)+btn(m.id?'保存连接':'接入为 Agent','svc-save',disabled||((m.preview===null)?'disabled':''),true));
 }
 function invalidate(m){
  m.preview=null;m.error='';m.note='';
  const save=document.querySelector('[data-action="svc-save"]');if(save)save.disabled=true;
  document.querySelector('.svc-result')?.remove();
  document.querySelector('.svc-fields ~ [role="alert"]')?.remove();
  document.querySelector('.svc-fields ~ [role="status"]')?.remove();
 }
 function input(el,changed=false){
  const key=el.dataset.serviceField,m=getState().ui.modal;
  if(!key||m?.type!=='service-api')return false;
  if((el.type==='checkbox'||el.tagName==='SELECT')&&!changed)return true;
  if(!m.id){
   if(el.type!=='checkbox'&&el.tagName!=='SELECT'&&changed)return true;
   if(key==='address'&&m.address!==el.value){
    Object.assign(m,{operations:[],choice:'',needSample:false,example:'',key:''});
    const secret=document.getElementById('svc-key');if(secret)secret.value='';
    for(const id of ['svc-choice','svc-example'])document.getElementById(id)?.closest('label')?.remove();
   }
   if(key==='choice'){m.needSample=!!m.operations[Number(el.value)]?.query_param;m.example='';}
   m[key]=el.value;invalidate(m);if(key==='choice')render();return true;
  }
  if(key==='operation'){
   const op=m.operations[Number(el.value)];m.path=op?.path||'';m.param=op?.query_param||'';invalidate(m);render();return true;
  }
  if(el.type!=='checkbox'&&changed)return true;
  if(key==='url'){
   m.operations=[];m.param='';m.key='';m.path='';m.sample='';
   for(const id of ['svc-key','svc-path']){const field=document.getElementById(id);if(field)field.value='';}
   document.getElementById('svc-operations')?.closest('label')?.remove();
  }
  if(key==='path'){m.param='';const choice=document.getElementById('svc-operations');if(choice)choice.value='-1';}
  if(key==='url'||key==='path'){document.querySelector('.svc-extra-queries')?.remove();document.getElementById('svc-sample')?.closest('label')?.remove();}
  m[key]=el.type==='checkbox'?el.checked:el.value;invalidate(m);return true;
 }
 async function action(key,attrs){
  if(key==='service-open'){await open(attrs.id);return true;}
  if(!key.startsWith('svc-'))return false;
  const m=getState().ui.modal;if(!m||m.busy)return true;
  if(key==='svc-use-address'){
   Object.assign(m,{address:m.presets[Number(attrs.index)].url,key:'',alias:'',example:'',needSample:false,operations:[],choice:'',error:'',note:''});render();return true;
  }
  m.busy=true;m.error='';m.note='';render();
  try{
   if(key==='svc-quick'){await quickConnect(m);return true;}
   const d=await sealCredentials({url:m.url,name:m.name,path:m.path,query_param:m.param||'',sample:m.sample||'',api_key:m.key||'',clear_token:!!m.clear,agent_id:m.id,workspace_id:m.wid,verified_at:m.revision},api);
   const endpoint={'svc-discover':'discover','svc-verify':'verify','svc-save':'connect'}[key];
   const result=await api(base+endpoint,{method:'POST',body:d});
   if(!isCurrent(m))return true;
   if(key==='svc-discover'){
    m.operations=result.operations;m.preview=null;
    if(m.operations.length){const op=m.operations.find(o=>o.path===m.path)||m.operations[0];m.path=op.path;m.param=op.query_param;}
    else m.note='未找到公开的查询清单，可按服务文档直接填写路径。';
   }else if(key==='svc-verify')m.preview=result.preview;
   else{m.key='';m.done=result.agent_id;await refresh();}
  }catch(e){m.error=e.message;m.preview=null;if(['SERVICE_AUTH','AGENT_ALREADY_EXISTS','SERVICE_NAME'].includes(e.code))m.showOptions=true;}
  finally{m.busy=false;if(isCurrent(m))render();}return true;
 }
 return {open,paint,input,action};
}
