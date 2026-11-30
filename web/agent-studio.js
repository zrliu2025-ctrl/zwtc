import {toggleRecipient} from './agent-audience.js';
import {toneExample} from './studio-customization.js';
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
 function resetInput(m){Object.assign(m,{note:'',references:[],customIntent:false,panel:null,tuning:null,preview:null,satisfiedPreview:null,previewBusy:false,previewInput:'',previewScenario:null,test:'',cases:[],result:null,tab:'basics',advanced:null,error:'',pendingMessage:null,refineCase:null,sharing:{scope:'private',groups:[],member_ids:[]},sharingDirty:false,basics:null,reviewed:false,pane:'chat',share:false,approval:false});}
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
  Object.assign(m,{cases:[],result:null,preview:null,advanced:null,approval:false,reviewed:false,caseLabel:null});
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
 function input(el,change=false){const key=el.dataset.studio,m=getState().ui.modal;
  if(el.dataset.styleSlider&&m?.type==='studio'){
   const id=el.dataset.styleSlider,fields=m.designer.controls.style,field=fields.find(f=>f.key===id),value=field.choices[Number(el.value)];
   el.setAttribute('aria-valuetext',value);el.closest('label').querySelector('output').textContent=value;
   const style=Object.fromEntries(fields.map(f=>[f.key,f.key===id?value:f.value]));
   const example=document.querySelector('.studio-tone-example');if(example)example.textContent='措辞示例 · '+toneExample(style);
   if(change&&!m.busy&&value!==field.value)void action('studio-adjust',{kind:'option',id:'style',key:id,value});
   return true;
  }
  if(m?.type==='studio'&&(el.dataset.studioScope||el.dataset.audienceMember)){
   if(el.dataset.studioScope){
    if(m.sharing.scope===el.value)return true;
    m.sharing={...m.sharing,scope:el.value};
   }else m.sharing={...m.sharing,member_ids:toggleRecipient(m.sharing.member_ids,el)};
   m.sharingDirty=true;m.error='';render();
   document.getElementById(el.id)?.focus({preventScroll:true});return true;
  }if(el.dataset.basic&&m?.type==='studio'){(m.basics??={})[el.dataset.basic]=el.value;
   const status=document.querySelector('.studio-status');if(status)status.textContent='草稿待保存';return true;}if(!key||!m)return false;m[key]=el.type==='checkbox'?el.checked:el.value;
  if(key==='note'){const send=document.getElementById('studio-send');if(send)send.disabled=m.busy||!(m.note.trim()||m.references?.length);}
  return true;}
 async function attach(files){
  const m=getState().ui.modal;if(m?.type!=='studio'||m.busy||!files.length)return;
  m.busy=true;m.progress='正在读取参考资料…';m.error='';render();
  try{
   const refs=[];
   for(const doc of files){
    const excerpt=await readDocument(doc);if(!excerpt)throw Error('没有提取到文字，可以直接粘贴相关段落。');
    refs.push({name:doc.name,excerpt});
   }
   m.references.push(...refs);m.pane='chat';
  }catch(e){m.error=e.message;}finally{m.busy=false;if(active(m))render();}
 }
 async function file(el){if(el.id!=='studio-file')return false;await attach([...el.files]);return true;}
 function scrollChat(m,focus=false){
  requestAnimationFrame(()=>{if(!active(m))return;const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;
   if(focus)document.getElementById('studio-note')?.focus({preventScroll:true});});
 }
 async function preview(m,reuse=false){
  if(!reuse&&m.satisfiedPreview?.revision===m.revision){m.preview=m.satisfiedPreview;m.pane='chat';scrollChat(m);return;}
  const latest=m.messages.findLast(msg=>msg.card_id&&m.draft.skills.some(s=>s.id==='catalog.'+msg.card_id));
  const id=latest?.card_id||m.draft.skills.find(s=>s.id.startsWith('catalog.'))?.id.slice(8);
  if(!reuse){m.previewScenario=m.designer?.linked?'device_fault':null;m.previewInput=m.previewScenario?'打印机报告故障 E04。':m.designer?.samples[id]||m.draft.skills[0]?.description;}
  m.preview=null;m.previewBusy=true;m.pane='chat';m.progress='正在试用…';render();scrollChat(m);
  try{m.preview=await post(path(m)+'/preview',{revision:m.revision,test_input:m.previewInput,scenario:m.previewScenario});}
  finally{m.previewBusy=false;scrollChat(m);}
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
  if(op==='pane'){m.pane=d.pane;render();if(d.pane==='chat')scrollChat(m);return true;}
  if(op==='panel'){m.panel=m.panel===d.panel?null:d.panel;render();return true;}
  if(op==='tune'){m.tuning=m.tuning===d.id?null:d.id;render();return true;}
  if(op==='preview-done'){m.satisfiedPreview=m.preview;m.preview=null;render();return true;}
  if(op==='remove-reference'){m.references.splice(Number(d.index),1);render();return true;}
  if(op==='custom'){m.pane='chat';m.panel=null;m.customIntent=true;m.refineCase=null;render();scrollChat(m,true);return true;}
  if(op==='cancel-custom'){m.customIntent=false;render();return true;}
  if(op==='example'){if(m.note?.trim()||m.references?.length){m.note=[m.note,d.text].filter(Boolean).join('\n');render();scrollChat(m,true);return true;}m.note=d.text;return action('studio-send',{});}
  if(op==='refine'||op==='unquote'){m.tab='define';m.pane='chat';m.customIntent=false;m.refineCase=op==='refine'?m.caseLabel:null;render();document.getElementById('studio-note')?.focus();return true;}
  const previousTab=m.tab,previousDraft=m.draft;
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
   }else if(op==='preview'){await preview(m);}
   else if(op==='adjust'||op==='feedback'){
    const translationTone=d.value==='tone'&&m.designer?.controls.translate&&m.previewInput===m.designer.samples.translate;
    const data=op==='feedback'?{kind:'option',id:translationTone?'translate':'style',key:d.value,value:translationTone?'群内自然口语':d.value==='tone'?'自然亲切':'精简'}:{kind:d.kind,id:d.id,key:d.key,value:d.value};
    m.progress='正在保存设置…';render();
    Object.assign(m,await post(path(m)+'/adjust',{...data,revision:m.revision}));invalidateTest(m);
    if(op==='feedback')await preview(m,true);else if(d.kind==='bundle'||d.kind==='link')m.pane='chat';
    scrollChat(m);
   }else if(op==='card'||op==='drop-card'){
    const enabled=op==='drop-card'||!m.draft.skills.some(s=>s.id==='catalog.'+d.id);
    m.progress='正在更新能力…';render();Object.assign(m,await post(path(m)+'/card',{revision:m.revision,card_id:d.id,enabled}));invalidateTest(m);m.pane='chat';m.panel=null;if(!enabled)m.tuning=null;scrollChat(m);
   }else if(op==='send'){
    const message=(m.note||'').trim()||(m.references?.length?'请根据参考资料调整工作方式。':'');if(!message)return true;
    const content=m.refineCase?'针对刚才的「'+m.refineCase+'」测试，我希望调整：'+message:m.customIntent?'请新增一项能力：'+message:message;
    m.pendingMessage=content;m.progress='正在整理工作规则';render();
    const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;
    const state=await post(path(m)+'/chat',{message:content,revision:m.revision,...(m.references?.length?{references:m.references}:{})});
    Object.assign(m,state,{note:'',customIntent:false,references:[],preview:null,result:null,cases:[],advanced:null,approval:false,refineCase:null,caseLabel:null});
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
  finally{m.pendingMessage=null;m.busy=false;if(active(m)){
   if(m.tab==='define'&&previousDraft&&previousDraft!==m.draft){
    const keys={wake:'triggers',skills:'skills',guard:'guardrails',style:'persona_prompt'};
    m.recentChanges=Object.entries(keys).filter(([,field])=>JSON.stringify(m.draft[field])!==JSON.stringify(previousDraft[field])).map(([key])=>key);
    m.changedAt=Date.now();
   }
   if(previousTab!==m.tab)getState().ui.resetModalScroll=true;render();}}return true;
 }
 return {open,paint,connectionView,action,input,file,attach};
}
