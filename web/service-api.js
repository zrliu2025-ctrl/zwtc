import {sealCredentials} from './agent-llm-form.js';

export function serviceApiUI({api,btn,shell,esc,openModal,render,refresh,getState}){
 const base='/api/service-agents/';
 const isCurrent=m=>getState().ui.modal===m;
 function choose(m,index){
  const preset=m.presets[Number(index)];
  Object.assign(m,{url:preset?.url||'',name:preset?.name||'',path:preset?.path||'',param:'',key:'',sample:'',operations:[],preview:null,note:'',error:'',clear:false});
 }
 async function open(id){
  const {S}=getState();openModal('service-api',{id,wid:S.workspace.id,busy:true,presets:[],operations:[],preview:null,param:''});
  const m=getState().ui.modal;
  try{
   const {presets}=await api(base+'presets?workspace_id='+encodeURIComponent(m.wid));m.presets=presets;
   if(id){
    const saved=await api(base+id);Object.assign(m,{name:saved.name,url:saved.url,path:saved.path,param:saved.query_param,key:'',hasToken:saved.has_token,revision:saved.verified_at});
   }else choose(m,presets.length===1?0:-1);
  }catch(e){m.error=e.message;}
  finally{m.busy=false;if(isCurrent(m))render();}
 }
 const field=(name,title,value,type='text',extra='')=>`<label class="form-field" for="svc-${name}">${title}<input id="svc-${name}" data-service-field="${name}" type="${type}" value="${esc(value||'')}" ${extra}></label>`;
 function paint(m){
  const disabled=m.busy?'disabled':'';
  if(m.done)return shell('服务已接入',`<p><strong>${esc(m.name)}</strong> 已就绪。单聊或在群里 @ 它，都可查询已绑定的接口。</p>`,btn('加入群聊','join-agent',`data-id="${esc(m.done)}"`)+btn('单独查询','dm-agent',`data-id="${esc(m.done)}"`,true));
  const preset=m.presets.find(p=>p.url===m.url&&p.path===m.path);
  const selected=m.operations.findIndex(op=>op.path===m.path&&op.query_param===m.param);
  const body=`<fieldset class="setup-fieldset svc-fields" ${disabled}>
   ${!m.id&&m.presets.length?`<div class="svc-presets">${m.presets.map((p,i)=>btn(esc(p.name),'svc-preset',`data-index="${i}" aria-pressed="${m.url===p.url}"`)).join('')}${btn('其他服务','svc-preset','data-index="-1"')}</div>`:''}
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
  if(key==='svc-preset'){choose(m,attrs.index);render();return true;}
  m.busy=true;m.error='';m.note='';render();
  try{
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
  }catch(e){m.error=e.message;m.preview=null;}
  finally{m.busy=false;if(isCurrent(m))render();}return true;
 }
 return {open,paint,input,action};
}
