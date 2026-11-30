import {formatMessageText} from './chat-presentation.js';
import {petPosition} from './pet-position.js';
import {createPetSecretary} from './pet-secretary.js';
const mascot='/brand/zhiwu-assistant.png';
const states={
 idle:['待机','打开小智私聊'],listening:['倾听','正在听你说'],queued:['已收到','任务已入队'],
 running:['思考','正在处理'],waiting_approval:['待审阅','有草稿等你审阅'],failed:['异常','任务遇到问题'],
 completed:['完成','任务已完成'],paused:['暂停','任务已暂停'],canceled:['已取消','任务已取消']
};
function petError(error){
 const message=String(error?.message||error||'');
 if(!message||/(?:ENOENT|EACCES|ENOTDIR|ECONNRESET|TypeError:|Error:|[/\\](?:Users|home|private)[/\\]|\.data[/\\]|\bat \S+\s*\()/i.test(message))return '小智暂时无法完成这次请求，请稍后重试。';
 return message;
}
export function createCompanionUI({api,esc,icon,goHome,toast,scope,navigate}){
 const root=document.getElementById('companion-root');
 let user=null,data=null,feed=null,timer,epoch=0,serial=0,opened=false,busy=false,selected=null,error='',loadError='',pending=null;
 let draftEdits=new Map(),historyMarkup='',jobMarkup='',position=null;
 const q=selector=>root.querySelector(selector);
 const secretary=createPetSecretary({root,api,esc,scope,refresh,open:()=>{selected=null;setOpen(true);},setError:msg=>{error=petError(msg);draw();},navigate:async source=>{setOpen(false);await navigate(source);}});
 function bind(id){
  if(user===id){if(user&&opened)secretary.draw();return;}
  position?.close();position=null;secretary.reset();epoch++;user=id;data=null;selected=null;pending=null;error='';loadError='';opened=false;busy=false;draftEdits.clear();
  clearTimeout(timer);feed?.close();feed=null;historyMarkup='';jobMarkup='';root.replaceChildren();
  if(!id)return;
  root.innerHTML=`<button type="button" id="zhiwu-pet" aria-label="与我的小智私聊" aria-controls="pet-panel" aria-expanded="false"><span class="pet-tab-name">小智</span><img src="${mascot}" alt="" draggable="false"><i></i></button>
   <section id="pet-panel" aria-label="我的小智私聊" hidden>
    <header><span class="pet-title"><strong>我的小智</strong><small>私人对话 · 仅你可见</small></span>
     <button type="button" class="pet-dock" data-pet="dock">贴边收起</button><button type="button" data-pet="home" title="打开我的空间">我的空间 ${icon('right')}</button><button type="button" data-pet="close" aria-label="收起小智">${icon('x')}</button></header>
    <div id="pet-history" role="log" aria-label="小智聊天记录"></div>
    <div id="pet-tools"><div class="pet-tool-bar"><button data-pet="tools" id="pet-tool-toggle" aria-expanded="false">秘书工具</button><small id="pet-scope-label"></small><button data-pet="clear-source" aria-label="清除所选引用或指令">×</button></div><div id="pet-tool-menu" hidden></div>
    <div id="pet-settings" hidden><label>工作偏好<textarea id="pet-pref" maxlength="1000" rows="2"></textarea></label><label>每日简报（北京时间，留空关闭）<input type="time" id="pet-brief-time"></label><label>简报频道<select id="pet-brief-space"></select></label><button data-pet="save-settings">保存设置</button><div id="pet-follow-list"></div></div></div>
    <div id="pet-jobs"></div><div id="pet-review" hidden><div id="pet-action-fields"></div><label for="pet-body"></label><textarea id="pet-body" maxlength="12000"></textarea><label for="pet-review-note">审批备注（可选）</label><textarea id="pet-review-note" rows="1" maxlength="1000"></textarea><div><button data-pet="back">返回</button><button data-pet="reject">拒绝 / 退回修改</button><button data-pet="publish" class="pet-primary">确认发回原群</button></div></div>
    <div id="pet-feedback" role="status"></div><button id="pet-reconnect" data-pet="reconnect" hidden>重试</button>
    <form id="pet-compose"><textarea id="pet-input" rows="1" maxlength="16000" aria-label="给小智发私信" placeholder="和小智说点什么…"></textarea><button class="pet-primary" aria-label="发送私信">${icon('send')}</button></form>
   </section>`;
  root.dataset.docked=localStorage.getItem('zhiwu-pet-docked-'+user)||'true';
  root.dataset.side=localStorage.getItem('zhiwu-pet-side-'+user)==='left'?'left':'right';
  secretary.initialize();position=petPosition(root,q('#zhiwu-pet'),q('#pet-panel'),user);draw();refresh();
 }
 function setOpen(value){
  opened=value;root.dataset.open=String(value);q('#pet-panel').hidden=!opened;q('#zhiwu-pet').setAttribute('aria-expanded',String(opened));
  if(opened){draw();position?.place();refresh();q('#pet-input').focus({preventScroll:true});}
  else q('#zhiwu-pet').focus({preventScroll:true});
 }
 function draw(){
  if(!user)return;
  const jobs=data?.jobs||[],priority=jobs.find(j=>j.status==='waiting_approval')||jobs.find(j=>['running','queued'].includes(j.status))||jobs[0];
  let state=priority?.status||'idle';
  if(['completed','canceled'].includes(state)&&Date.now()-priority.updated_at>8000)state='idle';
  if(state==='idle'&&opened&&q('#pet-input').value)state='listening';
  if(state==='running'&&priority?.origin_id)state='working';
  root.dataset.motion=state;
  const label=state==='working'?'正在起草':(states[state]||states.idle)[1];
  q('#zhiwu-pet').title=label+' · 点击私聊';
  if(!opened)return;
  const history=(data?.messages||[]).map(m=>`<div class="pet-line ${m.sender_id===user?'mine':''}"><div class="pet-bubble message-content">${m.sender_id===user?esc(m.text):formatMessageText(m.text,{escape:esc})}${(m.sources||[]).map((r,i)=>r.kind==='web'&&/^https?:\/\//i.test(r.id)?`<a class="pet-source-link" href="${esc(r.id)}" target="_blank" rel="noopener noreferrer">[${i+1}] ${esc(r.label)}</a>`:`<button class="pet-source-link" data-pet="source" data-message="${esc(m.id)}" data-index="${i}">[${i+1}] ${esc(r.label)}</button>`).join('')}${m.sources?.some(r=>['task','work','file','message'].includes(r.kind))?`<button data-pet="group-from-sources" data-message="${esc(m.id)}">据此建群</button>`:''}</div></div>`).join('')||'<p class="pet-empty">有什么想私下交给我？</p>';
  if(history!==historyMarkup){
   const host=q('#pet-history'),end=host.scrollHeight-host.clientHeight-host.scrollTop<32||!historyMarkup;
   host.innerHTML=history;historyMarkup=history;if(end)host.scrollTop=host.scrollHeight;
  }
  const visible=jobs.filter(j=>['waiting_approval','queued','running','failed'].includes(j.status));
  const cards=visible.map(j=>`<div class="pet-job"><span><strong>${esc(j.waiting?.action?({group:'创建群聊',follow:'跟进事项',post:'群聊讨论',preference:'工作偏好'}[j.waiting.action]||'待确认'):j.origin_name||'私聊')}</strong><small>${esc(j.status==='failed'?'这次处理没有完成，可以重试。':j.waiting?.message||(j.progress?.message&&j.status==='running'?j.progress.message:(states[j.status]||states.idle)[1]))}</small></span>
   ${j.status==='waiting_approval'?`<button data-pet="review" data-id="${esc(j.id)}">${j.waiting?.action?'查看并确认':'审阅草稿'}</button>`:j.status==='failed'?`<button data-pet="retry" data-id="${esc(j.id)}">重试</button>`:''}</div>`).join('');
  if(jobMarkup!==cards){q('#pet-jobs').innerHTML=cards;jobMarkup=cards;}
  const review=jobs.find(j=>j.id===selected&&j.status==='waiting_approval');
  if(!review)selected=null;
  q('#pet-review').hidden=!review;q('#pet-jobs').hidden=!!review;q('#pet-compose').hidden=!!review;q('#pet-history').hidden=!!review;
  q('#pet-tools').hidden=!!review;secretary.showReview(review);secretary.draw();
  if(review){
   const note=q('#pet-review-note');if(note.dataset.job!==review.id){note.dataset.job=review.id;note.value='';}
   const w=review.waiting,custom=w.action?secretary.reviewText(w):null;
   q('#pet-review label[for="pet-body"]').textContent=custom?.title||'将发送到「'+review.origin_name+'」的正文';
   q('#pet-body').hidden=w.action==='follow';q('[data-pet="publish"]').textContent=custom?.button||'确认发回原群';
   const value=draftEdits.get(review.id)??review.waiting.content;
   if(q('#pet-body').value!==value)q('#pet-body').value=value;
   q('[data-pet="publish"]').disabled=busy||(!w.action||w.action==='post')&&!value.trim();
  }
  q('#pet-feedback').textContent=error||loadError;q('#pet-reconnect').hidden=busy||!(loadError||error&&pending);q('#pet-compose button').disabled=busy||!q('#pet-input').value.trim()||!data;
 }
 async function refresh(){
  if(!user)return;
  const current=epoch,request=++serial;
  try{
   const next=await api('/api/personal');
   if(current!==epoch||request!==serial)return;
   data=next;secretary.update(data);loadError='';
   if(!feed){
    feed=new EventSource('/api/events?workspace_id='+encodeURIComponent(data.workspace_id)+'&cursor='+data.cursor);
    feed.addEventListener('change',schedule);
    feed.addEventListener('ready',schedule);
   }
   draw();
   if(['completed','canceled'].includes(data.jobs[0]?.status)&&Date.now()-data.jobs[0].updated_at<8100){
    clearTimeout(timer);timer=setTimeout(draw,8200);
   }
  }catch(e){if(current!==epoch||request!==serial)return;loadError=petError(e);draw();clearTimeout(timer);timer=setTimeout(refresh,5000);}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(refresh,100);}
 async function perform(fn){
  if(busy||!user)return;
  const current=epoch;busy=true;error='';draw();
  try{await fn(current);if(current===epoch)await refresh();}
  catch(e){if(current===epoch)error=petError(e);}
  finally{if(current===epoch){busy=false;draw();}}
 }
 async function send(){
  const text=q('#pet-input').value.trim();if(!text||!data)return;
  const personal_context=secretary.context();if(pending?.text!==text||JSON.stringify(pending.personal_context)!==JSON.stringify(personal_context))pending={text,personal_context,client_id:crypto.randomUUID()};
  await perform(async current=>{
   await api('/api/conversations/'+data.conversation_id+'/messages',{method:'POST',body:pending});
   if(current===epoch){if(q('#pet-input').value.trim()===text)q('#pet-input').value='';pending=null;secretary.cleared();}
  });
 }
 root.addEventListener('submit',e=>{e.preventDefault();send();});
 root.addEventListener('input',e=>{if(e.target.id==='pet-body'&&selected)draftEdits.set(selected,e.target.value);draw();});
 root.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&opened){e.stopPropagation();if(selected){selected=null;draw();}else setOpen(false);}
  if(e.target.id==='pet-input'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}
 });
 root.addEventListener('click',async e=>{
  if(e.target.closest('#zhiwu-pet')){if(!position?.consumed(e)){if(!opened&&innerWidth<768){root.dataset.docked='false';localStorage.setItem('zhiwu-pet-docked-'+user,'false');}setOpen(!opened);}return;}
  const button=e.target.closest('[data-pet]');if(!button)return;
  const action=button.dataset.pet;
  try{if(await secretary.action(button))return;}catch(e){error=petError(e);draw();return;}
  if(action==='dock'){root.dataset.docked='true';localStorage.setItem('zhiwu-pet-docked-'+user,'true');setOpen(false);return;}
  if(action==='close'){setOpen(false);return;}
  if(action==='home'&&data){setOpen(false);try{await goHome(data);}catch(e){toast(e.message);}return;}
  if(action==='review'){selected=button.dataset.id;error='';draw();(q('#pet-body').hidden?q('#pet-follow-name'):q('#pet-body'))?.focus();return;}
  if(action==='back'){selected=null;draw();return;}
  if(action==='reconnect'){if(pending&&error)await send();else await refresh();return;}
  if(action==='retry')await perform(()=>api('/api/personal/jobs/'+button.dataset.id+'/retry',{method:'POST',body:{}}));
  if(action==='reject'){
   const job=data.jobs.find(j=>j.id===selected);if(!job)return;
   await perform(()=>api('/api/tasks/'+job.id+'/signals',{method:'POST',body:{decision:'rejected',comment:q('#pet-review-note').value,revision:job.revision,signal_id:crypto.randomUUID()}}));return;
  }
  if(action==='publish'){
   const j=data.jobs.find(j=>j.id===selected);if(!j)return;
   const content=q('#pet-body').value;
   await perform(async current=>{const w=j.waiting;await api(w.action?'/api/personal/actions/'+j.id+'/confirm':'/api/personal/reviews/'+j.id+'/publish',{method:'POST',body:{revision:j.revision,origin_id:j.origin_id,confirm:true,content,comment:q('#pet-review-note').value,...(w.action?secretary.choice(w):{})}});
    if(current===epoch){selected=null;draftEdits.delete(j.id);toast(w.action?'已确认，结果已记入私聊':'已发回「'+j.origin_name+'」');}});
  }
 });
 async function review(id){
  if(!user)return;
  setOpen(true);await refresh();selected=id;draw();
  if(selected)q('#pet-body').focus();
 }
 return {bind,refresh,review,attach:secretary.attach,ready:async()=>{if(!data)await refresh();}};
}
