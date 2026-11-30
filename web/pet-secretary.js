import {channelLabel} from './channel-label.js';
const modes={web:['查网页','输入要公开检索的问题…'],search:['查资料','想查哪个项目、问题或文件？'],group:['建群','告诉我群名、成员和要讨论的事…'],discussion:['讨论','你想讨论什么？'],minutes:['会议纪要','整理本群的决定、分歧和下一步'],follow:['跟进','跟进哪件事？由谁负责，何时提醒？'],brief:['今日简报','今天有哪些事需要我处理？']};
const labels={group:'确认建群',follow:'保存跟进',preference:'保存偏好',post:'确认发回原群'};
const stamp=n=>{const d=new Date(n);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
export function createPetSecretary({root,api,esc,scope,open,setError,refresh,navigate}){
 const q=s=>root.querySelector(s);
 let ref=null,detached=false,mode='auto',space=null,spaces=[],menu=false,settings=false,current=null,formKey='',generation=0,rosterLoaded=false;
 function reset(){generation++;ref=null;detached=false;mode='auto';space=null;spaces=[];menu=false;settings=false;current=null;formKey='';}
 function context(){
  const here=scope(),workspace_id=ref?.workspace_id||space||here.workspace_id;
  return {workspace_id,mode,...(!detached&&!ref&&workspace_id===here.workspace_id&&here.conversation_id?{conversation_id:here.conversation_id}:{}),...(ref?.message_id?{message_id:ref.message_id}:{}),...(ref?.file_id?{file_id:ref.file_id}:{}),...(ref?.basis_id?{basis_id:ref.basis_id}:{})};
 }
 function attach(value){ref=value;detached=false;mode='auto';menu=false;settings=false;open();draw();q('#pet-input').focus();}
 function draw(){
  if(!q('#pet-tools'))return;
  q('#pet-tool-menu').hidden=!menu;q('#pet-settings').hidden=!settings;
  q('#pet-tool-toggle').setAttribute('aria-expanded',String(menu));
  const label=ref?.label,here=scope(),ctx=context(),name=spaces.find(w=>w.id===ctx.workspace_id)?.name||here.workspace_name||'';
  q('#pet-scope-label').textContent=mode==='web'?'网页检索 · 仅使用本次问题':label||((mode!=='auto'?modes[mode]?.[0]+' · ':'')+(ctx.conversation_id&&here.workspace_id===ctx.workspace_id?here.conversation_name:name));
  q('[data-pet="clear-source"]').hidden=!ctx.conversation_id&&!ref&&mode==='auto';
  if(document.activeElement!==q('#pet-workspace')&&spaces.length){
   const html=spaces.map(w=>`<option value="${esc(w.id)}"${w.id===ctx.workspace_id?' selected':''}>${esc(channelLabel(w))}</option>`).join('');
   if(q('#pet-workspace').innerHTML!==html)q('#pet-workspace').innerHTML=html;
  }
 }
 async function loadSpaces(){const gen=generation;const result=await api('/api/workspaces');if(gen!==generation)return;spaces=result.workspaces;draw();}
 function initialize(){
  q('#pet-tool-menu').innerHTML=`<div class="pet-commands">${Object.entries(modes).map(([key,[label]])=>`<button type="button" data-pet="mode" data-id="${key}">${label}</button>`).join('')}</div><label>参考频道 <select id="pet-workspace"></select></label><button data-pet="settings">偏好与定时简报</button>`;
 }
 function cleared(){ref=null;detached=false;mode='auto';q('#pet-input').placeholder='和小智说点什么…';draw();}
 async function showReview(job){
  const w=job?.waiting,action=w?.action,key=job?.id||'';
  if(formKey===key)return;formKey=key;rosterLoaded=false;
  const fields=q('#pet-action-fields');fields.replaceChildren();if(!job)return;
  const label=(name,field)=>`<label>${name}${field}</label>`,input=(id,value,max)=>`<input id="${id}" value="${esc(value||'')}" maxlength="${max}">`;
  if(action==='group'){
   fields.innerHTML=label('群名',input('pet-group-name',w.name,60))+'<fieldset><legend>邀请成员</legend><div id="pet-roster">正在获取成员…</div></fieldset>';
   if(w.unresolved?.length)fields.insertAdjacentHTML('beforeend',`<small>需手动选人或调整名单：${esc(w.unresolved.join('、'))}</small>`);
   try{const result=await api('/api/personal/roster?workspace_id='+encodeURIComponent(w.context.workspace_id));if(formKey!==key)return;
    const duplicate=new Set(result.candidates.filter((r,i,list)=>list.some((a,j)=>i!==j&&a.name===r.name)).map(r=>r.name));
    q('#pet-roster').innerHTML=result.candidates.map(r=>`<label><input type="checkbox" value="${esc(r.id)}" ${w.members.includes(r.id)?'checked':''}>${esc(r.name)} <small>${esc(r.detail||r.kind)}${duplicate.has(r.name)?' · '+esc(r.id.slice(-5)):''}</small></label>`).join('')||'频道中只有你';rosterLoaded=true;
   }catch(e){if(formKey===key)setError(e.message);}
  }else if(action==='follow')fields.innerHTML=label('事项',input('pet-follow-name',w.name,180))+label('负责人',input('pet-assignee',w.assignee,80))+label('提醒时间',`<input id="pet-due" type="datetime-local" value="${w.due_at?stamp(w.due_at):''}">`);
 }
 function reviewText(w){return {title:w.action==='group'?'建群到「'+w.workspace_name+'」 · 开场消息':w.action==='follow'?'记录私人跟进':w.action==='preference'?'我的工作偏好':'将发送到「'+w.origin_name+'」的正文',button:labels[w.action]};}
 function choice(w){
  const d={action:w.action,content:q('#pet-body').value};
  if(w.action==='group'){
   if(!rosterLoaded)throw Error('成员名单尚未加载，请重新打开预览');
   d.name=q('#pet-group-name').value;d.members=[...q('#pet-roster').querySelectorAll('input:checked')].map(el=>el.value);
  }
  if(w.action==='follow'){d.name=q('#pet-follow-name').value;d.assignee=q('#pet-assignee').value;d.due_at=new Date(q('#pet-due').value).getTime();if(!Number.isFinite(d.due_at))throw Error('请选择提醒时间');}
  return d;
 }
 function update(data){current=data;draw();}
 function followList(){
  q('#pet-follow-list').innerHTML=(current?.followups||[]).map(f=>`<div class="pet-job"><span>${esc(f.title)}<small>${esc(f.assignee)} · ${esc(new Date(f.due_at).toLocaleString())}</small></span><button data-pet="done" data-id="${esc(f.id)}">完成</button></div>`).join('');
 }
 async function action(button){
  const key=button.dataset.pet,id=button.dataset.id;
  if(key==='group-from-sources'){const m=current?.messages.find(m=>m.id===button.dataset.message),source=m?.sources.find(r=>r.workspace_id);if(!source)return true;ref={workspace_id:source.workspace_id,basis_id:m.id,label:'所选查找结果'};mode='group';menu=false;q('#pet-input').value='根据刚才查到的资料，帮我建一个讨论群，先拟好议题。';q('#pet-input').dispatchEvent(new Event('input',{bubbles:true}));q('#pet-input').focus();draw();}
  else if(key==='tools'){menu=!menu;settings=false;draw();if(menu)await loadSpaces();}
  else if(key==='mode'){mode=id;menu=false;q('#pet-input').placeholder=modes[id][1];if(['brief','minutes'].includes(id)&&!q('#pet-input').value)q('#pet-input').value=modes[id][1];q('#pet-input').dispatchEvent(new Event('input',{bubbles:true}));q('#pet-input').focus();draw();}
  else if(key==='clear-source'){cleared();detached=true;draw();}
  else if(key==='source'){const m=current?.messages.find(m=>m.id===button.dataset.message),source=m?.sources[Number(button.dataset.index)];if(source)await navigate(source);}
  else if(key==='settings'){menu=false;settings=true;q('#pet-pref').value=current?.settings.preference||'';q('#pet-brief-time').value=current?.settings.brief_time||'';const saved=current?.settings.brief_workspace;const options=spaces.length?spaces:[{id:context().workspace_id,name:scope().workspace_name}];q('#pet-brief-space').innerHTML=options.map(w=>`<option value="${esc(w.id)}" ${w.id===(saved||context().workspace_id)?'selected':''}>${esc(channelLabel(w))}</option>`).join('');followList();draw();}
  else if(key==='save-settings'){await api('/api/personal/settings',{method:'POST',body:{preference:q('#pet-pref').value,brief_time:q('#pet-brief-time').value,workspace_id:q('#pet-brief-space').value}});settings=false;await refresh();draw();}
  else if(key==='done'){await api('/api/personal/followups/'+id+'/done',{method:'POST',body:{}});await refresh();followList();}
  else return false;
  return true;
 }
 root.addEventListener('change',e=>{if(e.target.id==='pet-workspace'){space=e.target.value;ref=null;draw();}});
 const mime='application/x-zhiwu-reference';
 document.addEventListener('dragstart',e=>{const node=e.target.closest('[draggable="true"][data-pet-ref]');if(!node||!q('#zhiwu-pet'))return;const r={workspace_id:scope().workspace_id,[node.dataset.petRef+'_id']:node.dataset.id,label:shortLabel(node)};e.dataTransfer.setData(mime,JSON.stringify(r));e.dataTransfer.effectAllowed='copy';root.classList.add('pet-drop-ready');});
 document.addEventListener('dragend',()=>root.classList.remove('pet-drop-ready'));
 root.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes(mime)){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
 root.addEventListener('drop',e=>{if(!e.dataTransfer.types.includes(mime))return;e.preventDefault();root.classList.remove('pet-drop-ready');try{const r=JSON.parse(e.dataTransfer.getData(mime));if(r.workspace_id&&(r.message_id||r.file_id))attach(r);}catch{}});
 function shortLabel(node){return (node.querySelector('.message-content')?.textContent||node.title||node.textContent||'参考资料').trim().slice(0,65);}
 return {reset,initialize,draw,context,attach,cleared,action,showReview,reviewText,choice,update};
}
