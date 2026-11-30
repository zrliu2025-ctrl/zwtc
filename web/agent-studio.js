import {toggleRecipient} from './agent-audience.js';
import {studioView} from './studio-view.js';
export {joinRules} from './studio-view.js';
import {sealCredentials} from './agent-llm-form.js';
const base='/api/agent-studio/';
async function readDocument(file){
 if(file.size>4*1024*1024)throw Error('请选择 4 MB 以内的 TXT、MD 或 PDF 文件');
 if(/\.(txt|md)$/i.test(file.name))return (await file.text()).trim().slice(0,8500);
 if(!/\.pdf$/i.test(file.name))throw Error('支持 TXT、MD 和有文字层的 PDF');
 const pdf=await import('/vendor/pdfjs/build/pdf.min.mjs');
 pdf.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/build/pdf.worker.min.mjs';
 const doc=await pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 try{let out='';for(let n=1;n<=Math.min(doc.numPages,30)&&out.length<8500;n++){
  const page=await doc.getPage(n),content=await page.getTextContent();
  out+=content.items.map(x=>x.str||'').join(' ')+'\n';page.cleanup();
 }return out.trim().slice(0,8500);}finally{await doc.destroy();}
}
export function studioUI({api,esc,btn,icon,shell,getState,openModal,render,refresh}){
 const post=(url,data={})=>api(base+url,{method:'POST',body:data});
 const active=m=>getState().ui.modal===m;
 const path=m=>'sessions/'+m.draft.id;
 const actionBtn=(label,key,attrs='')=>btn(label,'studio-'+key,attrs);
 function resetInput(m){Object.assign(m,{note:'',test:'',cases:[],result:null,tab:'basics',advanced:null,error:'',pendingMessage:null,refineCase:null,sharing:{scope:'private',groups:[],member_ids:[]},sharingDirty:false,basics:null,reviewed:false,pane:'chat',share:false,approval:false});}
 async function load(m,id,template){
  resetInput(m);
  const state=id?await api(base+'sessions/'+id):await post('sessions',{workspace_id:m.wid,from_template_id:template});
  Object.assign(m,state);if(state.editing_agent_id){const a=getState().S.agents.find(a=>a.id===state.editing_agent_id);m.share=!!a?.sharedTemplate;}
 }
 async function open(editId){
  const {S}=getState();openModal('studio',{wid:S.workspace.id,busy:true,sessions:[],templates:[],tab:'basics'});
  const m=getState().ui.modal;
  try{const q='?workspace_id='+encodeURIComponent(m.wid);
   const [drafts,library]=await Promise.all([api(base+'sessions'+q),api(base+'templates'+q)]);
   m.sessions=drafts.sessions;m.templates=library.templates;
   if(editId){resetInput(m);const edited=await post('sessions/'+editId+'/edit');Object.assign(m,edited,{share:edited.shared});}
   else await load(m,m.sessions[0]?.id);
  }catch(e){m.error=e.message;}finally{m.busy=false;if(active(m))render();}
 }
 const paintView=studioView({esc,btn,icon,shell});
 const paint=m=>paintView(m,getState().S.serviceApiEnabled,getState().S);
 function invalidateTest(m){
  Object.assign(m,{cases:[],result:null,advanced:null,approval:false,reviewed:false,caseLabel:null});
 }
 async function saveBasics(m){
  const edits=m.basics||{};
  if(m.sharingDirty&&m.sharing.scope==='members'&&!m.sharing.member_ids.length)throw Error('请选择至少一位频道成员。');
  const patch={};
  if('name' in edits&&edits.name.trim()!==m.draft.name){
   if(!edits.name.trim())throw Error('请给 Agent 起一个名称。');
   patch.name=edits.name.trim();
  }
  if(edits.category&&edits.category!==m.draft.category)patch.category=edits.category;
  for(const [field,key] of Object.entries({auto:'L1_auto',notify:'L2_notify',approval:'L3_approval_required'})){
   if(!(field in edits))continue;
   const rules=edits[field].split(/\n+/).map(s=>s.trim()).filter(Boolean);
   if(JSON.stringify(rules)!==JSON.stringify(m.draft.guardrails[key])){
    patch.guardrails??={...m.draft.guardrails};patch.guardrails[key]=rules;
   }
  }
  if(Object.keys(patch).length||m.sharingDirty){
   const data={revision:m.revision,patch};
   if(m.sharingDirty)data.sharing=m.sharing;
   Object.assign(m,await post(path(m)+'/draft',data));m.sharingDirty=false;invalidateTest(m);
  }
  m.basics=null;
 }
 function connectionView(m){
  if(!m.info)return shell('高级连接器',esc(m.error||'正在读取连接配置…'));
  const opts=m.info.devices.map(x=>`<option value="${esc(x.id)}" ${m.info.device_id===x.id?'selected':''}>${esc(x.name)}</option>`).join('');
  return shell('高级连接器',`<div class="studio-connect"><p>当前使用${m.info.custom_model?'自定义模型':'平台默认模型'}。</p>${m.isDevice?`<label>读取已接入设备的上报状态<select id="studio-device"><option value="">使用虚拟设备</option>${opts}</select></label>${actionBtn('保存设备绑定','bind-device')}`:''}
  <details id="studio-byok" ${m.info.supports_custom_model?'':'hidden'}><summary>绑定自定义模型</summary><label>接口地址<input data-studio="url" id="studio-url" value="${esc(m.url||'')}" placeholder="https://…/v1"></label><label>模型名称<input data-studio="model" id="studio-model" value="${esc(m.model||'')}"></label><label>接口协议<select data-studio="wire" id="studio-wire"><option value="responses">Responses</option><option value="chat_completions" ${m.wire==='chat_completions'?'selected':''}>Chat Completions</option></select></label><label>API Key<input data-studio="key" type="password" autocomplete="off" value="${esc(m.key||'')}"></label><label>额外授权头（可选）<input type="password" data-studio="actor" value="${esc(m.actor||'')}" placeholder="x-openai-actor-authorization"></label>${actionBtn('测试并保存连接','bind-model',m.busy?'disabled':'')}</details>${m.info.custom_model?actionBtn('恢复平台默认模型','default-model'):''}</div>${m.error?`<p class="form-error">${esc(m.error)}</p>`:''}`,btn('完成','close-modal'));
 }
 function input(el){const key=el.dataset.studio,m=getState().ui.modal;if(m?.type==='studio'&&(el.dataset.studioScope||el.dataset.audienceMember)){
   if(el.dataset.studioScope){
    if(m.sharing.scope===el.value)return true;
    m.sharing={...m.sharing,scope:el.value};
   }else m.sharing={...m.sharing,member_ids:toggleRecipient(m.sharing.member_ids,el)};
   m.sharingDirty=true;m.error='';render();
   document.getElementById(el.id)?.focus({preventScroll:true});return true;
  }if(el.dataset.basic&&m?.type==='studio'){(m.basics??={})[el.dataset.basic]=el.value;
   const status=document.querySelector('.studio-status');if(status)status.textContent='草稿待保存';return true;}if(!key||!m)return false;m[key]=el.type==='checkbox'?el.checked:el.value;return true;}
 async function file(el){
  if(el.id!=='studio-file')return false;const m=getState().ui.modal,doc=el.files?.[0];if(!doc||!m)return true;
  try{const content=await readDocument(doc);if(!content)throw Error('没有可提取的文字，可粘贴说明书片段。');m.note=((m.note||'')+'\n参考材料（'+doc.name+'，导入文字摘录）\n'+content).trim().slice(0,10000);m.error='';}catch(e){m.error=e.message;}if(active(m))render();return true;
 }
 async function action(key,d){
  if(!key.startsWith('studio-'))return false;
  let m=getState().ui.modal;const op=key.slice(7);
  if(op==='edit'){await open(d.id);return true;}
  if(op==='connections'){
   const a=getState().S.agents.find(a=>a.id===d.id);openModal('studio-connection',{id:d.id,isDevice:a?.category==='device'});m=getState().ui.modal;
   try{m.info=await api(base+'sessions/'+m.id+'/connection');}catch(e){m.error=e.message;}if(active(m))render();return true;
  }
  if(!m||m.busy)return true;
  if(op==='pane'){m.pane=d.pane;render();return true;}
  if(op==='example'){m.note=d.text;render();document.getElementById('studio-note')?.focus();return true;}
  if(op==='refine'||op==='unquote'){m.tab='define';m.pane='chat';m.refineCase=op==='refine'?m.caseLabel:null;render();document.getElementById('studio-note')?.focus();return true;}
  const previousTab=m.tab;
  m.error='';m.busy=true;m.progress='';
  try{
   if(m.basics||m.sharingDirty){render();await saveBasics(m);}
   if(op==='save-basics')return true;
   if(['bind-model','bind-device','default-model'].includes(op)){
    const route='sessions/'+m.id+'/connection';
    if(op==='bind-device')await post(route,{kind:'device',device_id:document.getElementById('studio-device').value});
    if(op==='default-model')await post(route,{kind:'default_model'});
    if(op==='bind-model'){
     const config=await sealCredentials({base_url:m.url||'',model_name:m.model||'',deployment:'intranet',protocol:m.wire||'responses',api_key:m.key||'',custom_headers:m.actor?{'x-openai-actor-authorization':m.actor}:{}},api);
     await post(route,{kind:'model',config});m.key='';m.actor='';
    }m.info=await api(base+route);
   }else if(['clone','resume','new'].includes(op)){
    await load(m,op==='resume'?d.id:null,op==='clone'?d.id:null);
    m.sessions=(await api(base+'sessions?workspace_id='+encodeURIComponent(m.wid))).sessions;
   }else if(op==='card'){
    const enabled=!m.draft.skills.some(s=>s.id==='catalog.'+d.id);
    m.progress='正在更新能力…';render();Object.assign(m,await post(path(m)+'/card',{revision:m.revision,card_id:d.id,enabled}));invalidateTest(m);
   }else if(op==='send'){
    const message=(m.note||'').trim();if(!message)throw Error('先写下你想让分身做的事。');
    const content=m.refineCase?'针对刚才的「'+m.refineCase+'」测试，我希望调整：'+message:message;
    m.pendingMessage=content;m.progress='正在整理工作规则';render();
    const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;
    const state=await post(path(m)+'/chat',{message:content,revision:m.revision});
    Object.assign(m,state,{note:'',result:null,cases:[],advanced:null,approval:false,refineCase:null,caseLabel:null});
    m.reviewed=false;
    requestAnimationFrame(()=>{const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;});
   }else if(op==='patch'){
    const patch=JSON.parse(document.getElementById('studio-config').value);Object.assign(m,await post(path(m)+'/draft',{revision:m.revision,patch}));invalidateTest(m);m.reviewed=true;
   }else if(op==='identity'){m.tab='identity';m.reviewed=true;}
   else if(op==='basics'||op==='define'){m.tab=op;}
   else if(op==='fit'||op==='cases'){if(!m.reviewed||m.readiness_score!==100)return true;m.tab='fit';if(!m.cases.length){render();m.cases=(await post(path(m)+'/fitting-room/cases',{revision:m.revision})).cases;}}
   else if(op==='run'||op==='case'){
    const c=op==='case'?m.cases[Number(d.index)]:null,txt=c?.input||m.test?.trim();if(!txt)throw Error('输入一句话或点选模拟事件。');
    m.caseLabel=c?.label||txt.slice(0,100);m.test=txt;m.result=null;m.progress='正在测试当前版本…';render();
    m.result=await post(path(m)+'/fitting-room/run',{revision:m.revision,...(c&&c.type!=='manual'?{simulated_event:{type:c.type,description:txt,properties:c.properties||{}}}:{test_input:txt})});
    m.tested_revision=m.result.revision;
    requestAnimationFrame(()=>{if(active(m))document.querySelector('.studio-result')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});});m.approval=m.result.status==='approval_required';
   }else if(op==='review')m.approval=true;
   else if(op==='accept-review'||op==='dismiss-review'){m.approval=false;m.result={...m.result,reply:m.result.reply+(op==='accept-review'?'（模拟同意）':'（模拟拒绝）')};}
   else if(op==='publish'){
    render();const done=await post(path(m)+'/publish',{revision:m.revision,share_as_template:!!m.share});m.published=true;m.publishedId=done.agent_id;m.sharing.scope=done.scope;m.shared=done.shared;await refresh();
   }
  }catch(e){m.error=e instanceof SyntaxError?'底层配置格式有误，请检查后再保存。':e.message;}
  finally{m.pendingMessage=null;m.busy=false;if(active(m)){if(previousTab!==m.tab)getState().ui.resetModalScroll=true;render();}}return true;
 }
 return {open,paint,connectionView,action,input,file};
}
