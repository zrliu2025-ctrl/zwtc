import {formatMessageText} from './chat-presentation.js';
import {sealCredentials} from './agent-llm-form.js';
const base='/api/agent-studio/';
const categories={device:'设备分身',admin:'行政秘书',professional:'专业专家',personal:'个人分身'};
const starters=['给办公设备做分身','做行政/会议秘书','做专业领域专家','做我的个人数字分身'];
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
export function joinRules(values){return values.map(item=>item.trim().replace(/[。．.!！?？、，,;；：:]+$/u,'')).filter(Boolean).join('、');}
function styleTags(prompt){
 const tags=['简洁','专业','耐心','严谨','友好','正式','亲切','幽默','温和','精确','直接'].filter(tag=>prompt.includes(tag));
 return (tags.length?tags:['自然交流']).slice(0,3);
}
export function studioUI({api,esc,btn,icon,shell,getState,openModal,render,refresh}){
 const post=(url,data={})=>api(base+url,{method:'POST',body:data});
 const active=m=>getState().ui.modal===m;
 const path=m=>'sessions/'+m.draft.id;
 const actionBtn=(label,key,attrs='')=>btn(label,'studio-'+key,attrs);
 function resetInput(m){Object.assign(m,{note:'',test:'',cases:[],result:null,tab:'preview',advanced:null,error:'',pendingMessage:null,refineCase:null,originalScope:null,share:false,team:false,approval:false});}
 async function load(m,id,template){
  resetInput(m);
  const state=id?await api(base+'sessions/'+id):await post('sessions',{workspace_id:m.wid,from_template_id:template});
  Object.assign(m,state);if(state.editing_agent_id){const a=getState().S.agents.find(a=>a.id===state.editing_agent_id);m.originalScope=a?.scope;m.team=a?.scope==='team';m.share=!!a?.sharedTemplate;}
 }
 async function open(editId){
  const {S}=getState();openModal('studio',{wid:S.workspace.id,busy:true,sessions:[],templates:[],tab:'preview'});
  const m=getState().ui.modal;
  try{const q='?workspace_id='+encodeURIComponent(m.wid);
   const [drafts,library]=await Promise.all([api(base+'sessions'+q),api(base+'templates'+q)]);
   m.sessions=drafts.sessions;m.templates=library.templates;
   if(editId){resetInput(m);const edited=await post('sessions/'+editId+'/edit');Object.assign(m,edited,{team:edited.scope==='team',share:edited.shared,originalScope:edited.scope});}
   else await load(m,m.sessions[0]?.id);
  }catch(e){m.error=e.message;}finally{m.busy=false;if(active(m))render();}
 }
 const labels={L1_auto:'可自主执行',L2_notify:'执行并提醒',L3_approval_required:'需要先确认'};
 function preview(m){
  const d=m.draft;
  if(!d.category)return '<div class="studio-empty">'+icon('spark')+'<strong>你的分身会做什么？</strong><p>选个开场，身份、办事步骤和权限会随对话显示在这里。</p></div>';
  const raw=d.summary.match(/[^。！？!?]+[。！？!?]?/gu)?.slice(0,2).join('')||'';
  const summary=Array.from(raw).length>110?Array.from(raw).slice(0,109).join('')+'…':raw;
  const config=Object.fromEntries(Object.entries(d).filter(([key,value])=>!['id','status','is_shared_template'].includes(key)&&value!==''&&value!==null));
  return `<div class="studio-identity"><small>${esc(categories[d.category])}</small><h3>${esc(d.name||'待命名分身')}</h3><p>${esc(summary)}</p><div class="studio-tones">${styleTags(d.persona_prompt).map(tag=>'<span>'+esc(tag)+'</span>').join('')}</div></div>
  <section><h4>何时主动行动</h4>${d.triggers.map(t=>`<p>${esc(t.condition)} → ${esc(t.wake_prompt)}</p>`).join('')||'<p>等你确定触发时机</p>'}</section>
  <section><h4>办事步骤</h4>${d.skills.map(s=>`<details id="studio-skill-${esc(s.id)}"><summary>${esc(s.name)}</summary><p>${esc(s.description)}</p><pre>${esc(s.sop_markdown)}</pre></details>`).join('')||'<p>告诉小智一个常见场景</p>'}</section>
  <section><h4>权限与红线</h4>${Object.entries(labels).map(([k,l])=>d.guardrails[k].length?`<div class="studio-rule"><b class="${k}">${l}</b><span>${esc(joinRules(d.guardrails[k]))}</span></div>`:'').join('')||'<p>等你划定权限</p>'}</section>
  <details id="studio-advanced" class="studio-advanced"><summary>高级 · 查看或微调底层配置</summary><textarea data-studio="advanced" id="studio-config" aria-label="底层工作规则">${esc(m.advanced??JSON.stringify(config,null,2))}</textarea>${actionBtn('保存微调','patch')}</details>`;
 }
 function fitting(m){
  const r=m.result,disabled=m.busy?'disabled':'';
  return `<p>试一句，或模拟一次事件。</p><div class="studio-cases">${m.cases.map((c,i)=>actionBtn(esc(c.label),'case',`data-index="${i}" ${disabled}`)).join('')||actionBtn('生成测试用例','cases',disabled)}</div>
  <label for="studio-test">自由测试</label><div class="studio-test-input"><textarea id="studio-test" data-studio="test" placeholder="输入原文、提问或一次请求" maxlength="4000">${esc(m.test||'')}</textarea>${actionBtn('运行测试','run',disabled)}</div>
  ${r?`<section class="studio-result" aria-live="polite"><small>${r.status==='approval_required'?'需人工审批':r.status==='denied'?'权限已拦截':'本次回复'}</small><div class="message-content rich-reply">${formatMessageText(r.reply,{escape:esc})}</div>${r.status==='approval_required'?actionBtn('查看模拟审批','review'):''}
  <details id="studio-trace"><summary>执行轨迹</summary><p>加载步骤 · ${r.loaded_skills.map(esc).join('、')||'无'}</p>${r.triggered_condition?`<p>触发条件 · ${esc(r.triggered_condition)}</p>`:''}${r.tool_calls.map(a=>`<p>${esc(a.tool)} · ${esc(({held:'已拦截',simulated:'模拟执行',denied:'未授权'})[a.status]||a.status)}</p>`).join('')}${r.triggered_guardrail?`<p>护栏 · ${esc(r.triggered_guardrail.level)} ${esc(r.triggered_guardrail.rule)}</p>`:''}${Object.keys(r.simulated_device_state||{}).length?`<pre>${esc(JSON.stringify(r.simulated_device_state,null,2))}</pre>`:''}</details></section>`:''}
  ${actionBtn('哪里不合适？告诉小智','refine')}`;
 }
 function paint(m){
  if(m.published)return shell('分身已发布',`<div class="studio-success">${icon('check')}<h3>${esc(m.draft.name)}</h3><p>${m.team?'频道成员可以在「频道目录」找到它。':m.originalScope==='groups'?'协作范围为指定群聊。':'协作范围为仅自己。'}${m.shared?' 脱敏模板已加入「同款广场」，频道成员可用它创建自己的分身。':''}</p></div>`,actionBtn('高级 · 连接器','connections',`data-id="${m.publishedId||m.draft.id}"`)+btn('加入群聊','join-agent',`data-id="${m.publishedId||m.draft.id}"`)+btn('去工作台使用','dm-agent',`data-id="${m.publishedId||m.draft.id}"`,true));
  if(!m.draft)return shell('裁缝工坊',`<p role="status">${esc(m.error||'正在打开草稿…')}</p>`,m.error?btn('重新打开','connect-agent'):'');
  const disabled=m.busy?'disabled':'',ready=m.readiness_score===100,tested=m.tested_revision===m.revision;
  const options=(m.templates.length||m.sessions.length)?`<details id="studio-library"><summary>草稿与同款广场</summary><div class="studio-options">${m.sessions.filter(s=>s.id!==m.draft.id).map(s=>actionBtn(esc(s.name||'未命名草稿'),'resume',`data-id="${esc(s.id)}"`)).join('')}${m.templates.map(s=>actionBtn('穿同款 · '+esc(s.name),'clone',`data-id="${esc(s.id)}"`)).join('')}${actionBtn('另开草稿','new')}</div></details>`:'';
  const body=`<div class="studio-grid"><div class="studio-left"><div class="studio-intro"><img src="/brand/zhiwu-assistant.png" alt=""><div><strong>裁缝小智</strong><p>不用填表，聊几句给你的 Agent 做件合身衣服。</p></div></div>${options}
  <div class="studio-transcript" id="studio-transcript">${m.messages.length||m.pendingMessage?m.messages.map(msg=>`<div class="studio-line ${msg.role==='user'?'mine':''}"><small>${msg.role==='user'?'我':'小智'}</small>${msg.role==='user'?'<p>'+esc(msg.content)+'</p>':'<div class="message-content rich-reply">'+formatMessageText(msg.content,{escape:esc})+'</div>'}</div>`).join(''):`<h3>想做一个怎样的分身？</h3><div class="studio-starters">${starters.map((s,i)=>actionBtn(s,'starter',`data-index="${i}" ${disabled}`)).join('')}</div>`}${m.pendingMessage?`<div class="studio-line mine"><small>我</small><p>${esc(m.pendingMessage)}</p></div><div class="studio-thinking" role="status"><i></i>裁缝小智正在为你整理规则…</div>`:''}</div>
  <div class="studio-compose">${m.refineCase?`<button class="studio-reference" data-action="studio-unquote" title="移除测试引用">针对「${esc(m.refineCase)}」调整 ×</button>`:''}<textarea aria-label="告诉小智你的想法" id="studio-note" ${disabled} data-studio="note" placeholder="描述一件你希望它替你做的事…" maxlength="10000">${esc(m.note||'')}</textarea><div><label class="studio-file">${icon('clip')} 导入说明书<input title="导入后可编辑，最多 8500 字，PDF 最多读取前 30 页" id="studio-file" type="file" accept=".txt,.md,.pdf" ${disabled}></label>${btn('发送','studio-send',disabled,true)}</div></div></div>
  <div class="studio-right"><div class="studio-tabs"><button aria-pressed="${m.tab==='preview'}" data-action="studio-preview">能力简历</button><button aria-pressed="${m.tab==='fit'}" data-action="studio-fit" ${ready?'':'disabled'}>试衣间</button></div><div class="studio-panel">${m.tab==='preview'?preview(m):fitting(m)}</div></div></div>
  ${m.approval?`<div class="studio-approval" role="alertdialog" aria-label="模拟审批"><strong>模拟审批</strong><p>${esc(m.result.triggered_guardrail.rule)}</p><p>动作已拦截，确认仅结束本次演练。</p>${actionBtn('模拟拒绝','dismiss-review')}${actionBtn('模拟同意','accept-review')}</div>`:''}
  ${m.error?`<p role="alert" class="studio-error">${esc(m.error)}</p>`:''}`;
  const footer=`<span class="studio-status" role="status">${m.mock_mode?'离线演练 · ':''}${m.busy?esc(m.progress||'处理中…'):tested?'当前版本已试用':ready?'请先在试衣间完成 1 次试测后再发布':esc(m.missing_hints?.[0]||'草稿已保存')}</span><label class="studio-share"><input type="checkbox" data-studio="team" ${m.team?'checked':''}>当前频道可用</label><label class="studio-share"><input type="checkbox" data-studio="share" ${m.share?'checked':''}>脱敏共享到同款广场</label>${m.tab==='fit'?actionBtn('← 返回能力简历','preview',disabled):btn('下一步：进入试衣间测试','studio-fit',disabled||(!ready?'disabled':''),ready&&!tested)}${btn('正式发布','studio-publish',disabled||(!tested?'disabled':''),true)}`;
  return shell('裁缝工坊',body,footer,true,'studio-modal');
 }
 function connectionView(m){
  if(!m.info)return shell('高级连接器',esc(m.error||'正在读取连接配置…'));
  const opts=m.info.devices.map(x=>`<option value="${esc(x.id)}" ${m.info.device_id===x.id?'selected':''}>${esc(x.name)}</option>`).join('');
  return shell('高级连接器',`<div class="studio-connect"><p>当前使用${m.info.custom_model?'自定义模型':'平台默认模型'}。</p>${m.isDevice?`<label>读取已接入设备的上报状态<select id="studio-device"><option value="">使用虚拟设备</option>${opts}</select></label>${actionBtn('保存设备绑定','bind-device')}`:''}
  <details id="studio-byok" ${m.info.supports_custom_model?'':'hidden'}><summary>绑定自定义模型</summary><label>接口地址<input data-studio="url" id="studio-url" value="${esc(m.url||'')}" placeholder="https://…/v1"></label><label>模型名称<input data-studio="model" id="studio-model" value="${esc(m.model||'')}"></label><label>接口协议<select data-studio="wire" id="studio-wire"><option value="responses">Responses</option><option value="chat_completions" ${m.wire==='chat_completions'?'selected':''}>Chat Completions</option></select></label><label>API Key<input data-studio="key" type="password" autocomplete="off" value="${esc(m.key||'')}"></label><label>额外授权头（可选）<input type="password" data-studio="actor" value="${esc(m.actor||'')}" placeholder="x-openai-actor-authorization"></label>${actionBtn('测试并保存连接','bind-model',m.busy?'disabled':'')}</details>${m.info.custom_model?actionBtn('恢复平台默认模型','default-model'):''}</div>${m.error?`<p class="form-error">${esc(m.error)}</p>`:''}`,btn('完成','close-modal'));
 }
 function input(el){const key=el.dataset.studio,m=getState().ui.modal;if(!key||!m)return false;m[key]=el.type==='checkbox'?el.checked:el.value;return true;}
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
  if(op==='refine'||op==='unquote'){m.refineCase=op==='refine'?m.caseLabel:null;render();document.getElementById('studio-note')?.focus();return true;}
  m.error='';m.busy=true;m.progress='';
  try{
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
   }else if(op==='send'||op==='starter'){
    const message=(op==='starter'?starters[Number(d.index)]:m.note||'').trim();if(!message)throw Error('先写下你想让分身做的事。');
    const content=m.refineCase?'针对刚才的「'+m.refineCase+'」测试，我希望调整：'+message:message;
    m.pendingMessage=content;m.progress='正在整理工作规则';render();
    const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;
    const state=await post(path(m)+'/chat',{message:content,revision:m.revision});
    Object.assign(m,state,{note:'',result:null,cases:[],advanced:null,approval:false,refineCase:null,caseLabel:null});
    if(m.tab==='fit'&&m.readiness_score!==100)m.tab='preview';
    requestAnimationFrame(()=>{const box=document.getElementById('studio-transcript');if(box)box.scrollTop=box.scrollHeight;});
   }else if(op==='patch'){
    const patch=JSON.parse(document.getElementById('studio-config').value);Object.assign(m,await post(path(m)+'/draft',{revision:m.revision,patch}),{cases:[],result:null,advanced:null});
   }else if(op==='preview')m.tab='preview';
   else if(op==='fit'||op==='cases'){m.tab='fit';if(!m.cases.length){render();m.cases=(await post(path(m)+'/fitting-room/cases',{revision:m.revision})).cases;}}
   else if(op==='run'||op==='case'){
    const c=op==='case'?m.cases[Number(d.index)]:null,txt=c?.input||m.test?.trim();if(!txt)throw Error('输入一句话或点选模拟事件。');
    m.caseLabel=c?.label||txt.slice(0,100);m.test=txt;m.result=null;m.progress='正在试用当前版本…';render();
    m.result=await post(path(m)+'/fitting-room/run',{revision:m.revision,...(c&&c.type!=='manual'?{simulated_event:{type:c.type,description:txt,properties:c.properties||{}}}:{test_input:txt})});
    m.tested_revision=m.result.revision;
    requestAnimationFrame(()=>{if(active(m))document.querySelector('.studio-result')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});});m.approval=m.result.status==='approval_required';
   }else if(op==='review')m.approval=true;
   else if(op==='accept-review'||op==='dismiss-review'){m.approval=false;m.result={...m.result,reply:m.result.reply+(op==='accept-review'?'（模拟同意）':'（模拟拒绝）')};}
   else if(op==='publish'){
    render();const done=await post(path(m)+'/publish',{revision:m.revision,share_as_template:!!m.share,scope:m.team?'team':m.originalScope==='groups'?undefined:'private'});m.published=true;m.publishedId=done.agent_id;m.team=done.scope==='team';m.originalScope=done.scope;m.shared=done.shared;await refresh();
   }
  }catch(e){m.error=e instanceof SyntaxError?'底层配置格式有误，请检查后再保存。':e.message;}
  finally{m.pendingMessage=null;m.busy=false;if(active(m))render();}return true;
 }
 return {open,paint,connectionView,action,input,file};
}
