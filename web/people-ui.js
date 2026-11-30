import {channelLabel} from './channel-label.js';
import {renderWorkbench} from './workbench-ui.js';
export function createPeopleUI({getState,api,esc,icon,btn,shell,render,toast,refresh,jumpMessage,showTask,officeUI,applyPreferences,avatar,systemArt,loadTaskPage=async()=>{}}){
 let generation=0,dashboard={key:'',loading:false,error:'',data:null};
 let secrets={current:'',next:'',confirm:''};
 const state=()=>getState(),post=(url,body)=>api(url,{method:'POST',body}),stamp=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 const field=(m,key,label,max=80)=>`<label class="people-field"><span>${label}</span><input id="people-${key}" data-people-field="${key}" value="${esc(m.profile[key]||'')}" maxlength="${max}" ${key==='name'?'required':''}></label>`;
 const notice=m=>`${m.error?`<p class="form-error" role="alert">${esc(m.error)}</p>${m.conflict?btn('重新加载最新设置','people-reload'):''}`:''}${m.success?`<p class="people-success" role="status">${icon('check')}${esc(m.success)}</p>`:''}`;
 function reset(){generation++;delete state().ui.workbenchTab;delete state().ui.workbenchLimit;dashboard={key:'',loading:false,error:'',data:null};secrets={current:'',next:'',confirm:''};}
 async function open(){secrets={current:'',next:'',confirm:''};const m={type:'people-settings',tab:'profile',loading:true};state().ui.modal=m;state().ui.focusModal=true;render();await load(m);}
 async function load(m){m.loading=true;m.error='';m.conflict=false;render();try{const [doc,networks,devices]=await Promise.all([api('/api/me'),api('/api/workspaces'),state().S.authMode==='local'?api('/api/auth/sessions'):Promise.resolve({sessions:[]})]);if(state().ui.modal!==m)return;Object.assign(m,{profile:{...doc.profile},preferences:{...doc.preferences},revision:doc.revision,auth:doc.auth,networks:networks.workspaces,sessions:devices.sessions,loading:false,dirty:false});render();}catch(e){if(state().ui.modal===m){m.loading=false;m.error=e.message;render();}}}
 function modal(m){
  if(m.type==='people-settings'){
   const tabs=[['profile','我的资料'],['appearance','外观'],['notifications','通知'],['account','账号与设备']];
   let body=m.loading?'<div class="empty">正在获取个人设置…</div>':!m.profile?notice(m)+btn('重新获取','people-reload'):'';
   if(m.profile&&!m.loading){
    if(m.tab==='profile')body=`<div class="people-avatar-row"><span class="people-avatar-preview">${m.avatarData||m.profile.avatarUrl?`<img src="${esc(m.avatarData||m.profile.avatarUrl)}" alt="头像预览">`:esc(Array.from(m.profile.name||'?')[0])}</span><div><button type="button" class="btn people-upload" data-action="people-avatar-choose">${icon('upload')}更换头像</button><input id="people-avatar" type="file" accept="image/png,image/jpeg,image/webp" hidden><p class="help">JPG、PNG 或 WebP，最大 4 MB</p></div>${m.avatarData||m.profile.avatarUrl?btn('移除','people-avatar-remove'):''}</div><div class="people-form-grid">${field(m,'name','昵称',50)}<label class="people-field"><span>邮箱</span><input value="${esc(m.profile.email)}" readonly aria-readonly="true"></label>${field(m,'department','部门')}${field(m,'jobTitle','岗位')}</div><label class="people-field"><span>个人介绍</span><textarea id="people-bio" data-people-field="bio" maxlength="200" rows="3" placeholder="让协作伙伴了解你">${esc(m.profile.bio)}</textarea></label><p class="help">头像、昵称和部门岗位会展示给同频道伙伴。</p>`;
    if(m.tab==='appearance')body=`<h3 class="people-subheading">外观</h3><div class="people-choices">${[['light','sun','浅色'],['dark','moon','深色'],['system','monitor','跟随系统']].map(([v,i,l])=>`<button data-action="people-choice" data-key="theme" data-value="${v}" class="${m.preferences.theme===v?'selected':''}" aria-pressed="${m.preferences.theme===v}">${icon(i)}${l}</button>`).join('')}</div><h3 class="people-subheading">消息密度</h3><div class="people-choices">${[['compact','紧凑'],['comfortable','舒适']].map(([v,l])=>`<button data-action="people-choice" data-key="density" data-value="${v}" class="${m.preferences.density===v?'selected':''}" aria-pressed="${m.preferences.density===v}">${icon('list')}${l}</button>`).join('')}</div><label class="people-field"><span>默认进入的频道</span><select id="people-default-network" data-people-pref="defaultWorkspaceId"><option value="">上次使用的频道</option>${(m.networks||[]).map(w=>`<option value="${esc(w.id)}" ${m.preferences.defaultWorkspaceId===w.id?'selected':''}>${esc(channelLabel(w))}</option>`).join('')}</select></label><p class="help">这些偏好随账号保存；保存后会应用到当前界面。</p>`;
    if(m.tab==='notifications')body=`<h3 class="people-subheading">通知角标</h3>${[['notifyMentions','提及我的消息','有人在群聊中 @ 你时，在通知中心显示角标。'],['notifyTasks','任务与工作单','任务需要处理、执行完成或工作单分派给你时显示角标。']].map(([k,l,h])=>`<label class="people-toggle"><span><strong>${l}</strong><small>${h}</small></span><input type="checkbox" data-people-pref="${k}" ${m.preferences[k]?'checked':''}></label>`).join('')}<p class="help">关闭角标后，通知历史仍可查看。静音会话的通知也会保留，但不计入角标。</p>`;
    if(m.tab==='account')body=`<div class="people-account-heading"><div><strong>${esc(m.profile.email)}</strong><p class="help">${m.auth.passwordEnabled?'邮箱与密码登录':'第三方账号登录'}</p></div>${state().S.authMode==='local'?btn('退出登录','logout'):''}</div>${m.auth.passwordEnabled?`<details class="people-password" id="people-password-panel"><summary>修改登录密码</summary><form id="people-password-form" autocomplete="off"><p class="help">至少 12 位；修改后其他设备会退出登录。</p><label class="people-field"><span>账号邮箱</span><input value="${esc(m.profile.email)}" type="text" name="username" autocomplete="username" readonly></label><label class="people-field"><span>当前密码</span><input id="people-current-password" type="password" data-people-secret="current" name="current-password" autocomplete="current-password"></label><label class="people-field"><span>新密码</span><input id="people-new-password" type="password" data-people-secret="next" name="new-password" autocomplete="new-password" minlength="12"></label><label class="people-field"><span>确认新密码</span><input id="people-confirm-password" type="password" data-people-secret="confirm" name="new-password" autocomplete="new-password"></label>${btn(m.busy?'正在更新…':'更新密码','people-password-save',(m.busy?'disabled ':'')+'type="button"',true)}</form></details>`:''}<div class="people-devices-heading"><h3>登录设备 <span>${m.sessions.length}</span></h3>${btn('刷新','people-sessions')}${m.sessions.some(s=>!s.current)?btn('退出其他设备','people-revoke-others'):''}</div><div class="people-devices">${m.sessions.map(s=>`<div class="people-device">${icon(s.userAgent.includes('Mobile')?'phone':'monitor')}<span class="grow"><strong>${esc(deviceName(s.userAgent))}${s.current?'<em>当前设备</em>':''}</strong><small>最近活动 ${stamp(s.lastSeenAt)} · 登录于 ${stamp(s.createdAt)}</small></span>${!s.current?btn('退出','people-revoke',`data-id="${esc(s.id)}" ${m.busy?'disabled':''}`):''}</div>`).join('')||'<p class="help">当前登录方式由身份提供方管理。</p>'}</div>`;
    body=`<nav class="people-tabs" aria-label="个人设置">${tabs.map(([k,l])=>`<button data-action="people-tab" data-tab="${k}" class="${m.tab===k?'active':''}" ${m.busy?'disabled':''} aria-pressed="${m.tab===k}">${l}</button>`).join('')}</nav><div class="people-settings-content"><fieldset class="people-fieldset" ${m.busy?'disabled':''}>${body}</fieldset>${notice(m)}</div>`;
   }
   return shell('个人设置',body,'<button class="btn narrow-guide" data-action="help">接入指南</button>'+btn('关闭','close-modal')+(m.profile?btn(m.busy?'正在保存…':m.dirty?'保存更改':'已保存','people-save',m.busy||!m.dirty?'disabled':'',true):''),true,'people-settings');
  }
  if(m.type==='people-bookmarks')return shell('我的收藏',`${m.loading?'<div class="empty">正在获取收藏…</div>':(m.items||[]).map(x=>`<div class="people-bookmark"><button data-action="people-bookmark-open" data-id="${esc(x.id)}" data-chat="${esc(x.conversation_id)}"><strong>${esc(x.sender_name||'成员')}<small>${esc(x.conversation_name)} · ${stamp(x.created_at)}</small></strong><p>${esc(x.text)}</p></button><button class="icon-button" data-action="people-bookmark" data-id="${esc(x.id)}" data-remove="true" aria-label="取消收藏">${icon('star')}</button></div>`).join('')||'<div class="empty">还没有收藏。可在消息右下角点击星标。</div>'}${notice(m)}`,btn('关闭','close-modal'),true);
  if(m.type==='people-chat-options'||m.type==='people-group-confirm'){
   const c=state().S.chats.find(chat=>chat.id===m.cid);
   if(!c)return shell('会话不可用','',btn('关闭','close-modal'));
   const p=state().S.conversationPreferences?.[c.id]||{},remove=c.isOwner?'解散群聊':'退出群聊';
   if(m.type==='people-group-confirm'){
    const detail=c.isOwner?'所有成员都将失去群聊访问权限。群内未结束的任务会被取消，自动化规则会停用。':'退出后，你将失去群聊访问权限。你在本群发起的未结束任务会被取消，你创建的群内自动化规则会停用。';
    return shell(remove,`<p class="group-confirm-copy">确定要${c.isOwner?'解散':'退出'}「<strong>${esc(c.name)}</strong>」吗？</p><p>${detail}</p>${notice(m)}`,
     btn('取消','people-chat-options',`data-id="${esc(c.id)}" ${m.busy?'disabled':''}`)+btn(m.busy?'正在处理…':remove,'people-group-remove',`data-destructive ${m.busy?'disabled':''}`));
   }
   const option=(key,value,label,symbol)=>btn(icon(symbol)+label,'people-chat-pref',`data-key="${key}" data-value="${value}" ${m.busy?'disabled':''}`);
   return shell('会话设置',`<div class="chat-options-name">${esc(c.name)}</div><div class="conversation-options">
    ${option('pinned',!p.pinnedAt,p.pinnedAt?'取消置顶':'置顶会话','pin')}
    ${option('muted',!p.muted,p.muted?'取消静音':'静音会话','bell')}
    ${option('archived',!p.archived,p.archived?'移回聊天列表':'归档会话','archive')}</div>
    <p class="chat-archive-hint">新消息会将会话移回聊天列表。静音会话会留在归档中。</p>
    ${c.kind==='group'?`<div class="chat-group-management">${btn(remove,'people-group-confirm',m.busy?'disabled':'')}</div>`:''}${notice(m)}`,'',false,'conversation-options-dialog');
  }
  return null;
 }
 function input(el){const m=state().ui.modal;if(m?.type!=='people-settings')return false;if(el.dataset.peopleField){m.profile[el.dataset.peopleField]=el.value;m.dirty=true;m.success='';dirtyButton();return true;}if(el.dataset.peoplePref){m.preferences[el.dataset.peoplePref]=el.type==='checkbox'?el.checked:el.value||null;m.dirty=true;m.success='';dirtyButton();return true;}if(el.dataset.peopleSecret){secrets[el.dataset.peopleSecret]=el.value;return true;}return false;}
 function dirtyButton(){const b=document.querySelector('[data-action="people-save"]');if(b){b.disabled=false;b.textContent='保存更改';}}
 function afterRender(){if(state().ui.modal?.type==='people-settings')for(const [k,id]of Object.entries({current:'people-current-password',next:'people-new-password',confirm:'people-confirm-password'})){const el=document.getElementById(id);if(el)el.value=secrets[k];}}
 async function avatarInput(el){if(el.id!=='people-avatar')return false;const m=state().ui.modal,file=el.files?.[0];if(!m||!file)return true;m.error='';try{if(file.size>4*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('请选择 4 MB 以内的 PNG、JPG 或 WebP 图片。');const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=192;canvas.height=192;const size=Math.min(img.width,img.height);canvas.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,192,192);m.success='';m.avatarData=canvas.toDataURL('image/webp',.82);if(m.avatarData.length>70000)throw new Error('头像仍然过大，请换一张图片。');m.dirty=true;}finally{URL.revokeObjectURL(url);}}catch(e){m.error=e.message;}if(state().ui.modal===m)render();return true;}
 async function busy(m,fn){if(m?.busy)return;m.busy=true;m.error='';m.success='';render();try{await fn();}catch(e){if(state().ui.modal===m){m.error=e.message;if(e.code==='SETTINGS_CHANGED')m.conflict=true;}else toast(e.message);}finally{if(state().ui.modal===m){m.busy=false;render();}}}
 async function action(a,d,event){const {S,ui}=state(),m=ui.modal;
  if(a==='settings'){await open();return true;}
  if(a==='close-modal'||a==='overlay'&&event.target===event.target.closest('.modal-overlay'))secrets={current:'',next:'',confirm:''};
  if(!a.startsWith('people-'))return false;
  if(a==='people-avatar-choose')document.getElementById('people-avatar')?.click();
  if(a==='people-tab'){if(m.busy)return true;m.tab=d.tab;m.error='';m.success='';secrets={current:'',next:'',confirm:''};render();}
  if(a==='people-reload'){await load(m);}
  if(a==='people-choice'){m.preferences[d.key]=d.value;m.dirty=true;m.success='';render();}
  if(a==='people-avatar-remove'){m.avatarData='';m.profile.avatarUrl=null;m.dirty=true;m.success='';render();}
  if(a==='people-save')await busy(m,async()=>{const doc=await post('/api/me',{revision:m.revision,profile:{...m.profile,...(m.avatarData!==undefined?{avatarData:m.avatarData}:{})},preferences:m.preferences});m.profile={...doc.profile};m.preferences={...doc.preferences};m.revision=doc.revision;delete m.avatarData;m.dirty=false;m.success='设置已保存';applyPreferences(doc.preferences);await refresh();});
  if(a==='people-password-save')await busy(m,async()=>{if(secrets.next.length<12)throw new Error('新密码至少需要 12 位。');if(secrets.next!==secrets.confirm)throw new Error('两次新密码不一致，请重新确认。');await post('/api/auth/password',{currentPassword:secrets.current,newPassword:secrets.next});secrets={current:'',next:'',confirm:''};m.sessions=(await api('/api/auth/sessions')).sessions;m.success='密码已更新，其他设备已退出。';});
  if(a==='people-sessions')await busy(m,async()=>{m.sessions=(await api('/api/auth/sessions')).sessions;m.success='设备列表已更新';});
  if(a==='people-revoke-others'||a==='people-revoke')await busy(m,async()=>{await post('/api/auth/sessions',a==='people-revoke'?{action:'revoke',sessionId:d.id}:{action:'revokeOthers'});m.sessions=(await api('/api/auth/sessions')).sessions;m.success='已退出所选设备';});
  if(a==='people-chat-options'){if(m?.busy)return true;ui.modal={type:'people-chat-options',cid:d.id||ui.chatId};ui.focusModal=true;render();}
  if(a==='people-chat-pref')await busy(m,async()=>{
   await post('/api/conversations/'+m.cid+'/preferences',{[d.key]:d.value==='true'});
   if(d.key==='archived'&&ui.modal===m){ui.modal=null;toast(d.value==='true'?'会话已归档':'已移回聊天列表');}
   await refresh();
  });
  if(a==='people-group-confirm'&&m&&!m.busy){ui.modal={type:'people-group-confirm',cid:m.cid};ui.focusModal=true;render();}
  if(a==='people-group-remove'&&m?.type==='people-group-confirm')await busy(m,async()=>{
   const c=S.chats.find(chat=>chat.id===m.cid);if(!c)return;
   await post('/api/conversations/'+c.id+(c.isOwner?'/disband':'/leave'),{});
   if(ui.modal===m)ui.modal=null;
   await refresh();toast(c.isOwner?'群聊已解散':'已退出群聊');
  });
  if(a==='people-bookmark'){const saved=d.remove!=='true'&&!S.bookmarks?.includes(d.id);await post('/api/messages/'+d.id+'/bookmark',{bookmarked:saved});S.bookmarks=saved?[...(S.bookmarks||[]),d.id]:(S.bookmarks||[]).filter(x=>x!==d.id);if(m?.type==='people-bookmarks')m.items=m.items.filter(x=>x.id!==d.id);render();toast(saved?'已加入我的收藏':'已取消收藏');}
  if(a==='people-bookmarks'){const current={type:'people-bookmarks',loading:true};ui.modal=current;ui.focusModal=true;render();try{current.items=(await api('/api/bookmarks?workspace_id='+encodeURIComponent(S.workspace.id))).items;}catch(e){current.error=e.message;}if(ui.modal===current){current.loading=false;render();}}
  if(a==='people-bookmark-open')await jumpMessage(d.chat,d.id);
  if(a==='people-dashboard-refresh')await loadDashboard(true);
  if(a==='people-workbench-tab'){ui.workbenchTab=d.tab;ui.workbenchLimit=4;render();}
  if(a==='people-workbench-more'){ui.workbenchLimit=(ui.workbenchLimit||4)+4;render();}
  if(a==='people-workbench-metric'){
   ui.workbenchTab={attention:'attention',active:'active',work_items:'work',completed_today:'completed'}[d.metric]||'attention';ui.workbenchLimit=4;render();document.getElementById('wb-my-work')?.scrollIntoView({block:'nearest'});
  }
  if(a==='people-workbench-files'){ui.view='resources';ui.resourceSection='files';ui.inspector=false;render();await officeUI.load();}
  if(a==='people-workbench-all'){ui.view='tasks';ui.taskSection=d.section==='work'?'work':'execution';ui.inspector=false;ui.taskFilter=d.section==='active'?'active':d.section==='completed'?'completed':'all';ui.taskMine=false;ui.taskSearch='';ui.taskChatFilter='';render();await officeUI.load();if(ui.taskSection==='execution')await loadTaskPage(true);}

  return true;
 }
 async function loadDashboard(force=false){const {S,ui}=state();if(ui.view!=='dashboard')return;const key=S.user.id+':'+S.workspace.id;if(dashboard.loading||!force&&dashboard.key===key&&Date.now()-dashboard.loadedAt<8000)return;const gen=generation;dashboard={key,loading:true,error:'',data:dashboard.key===key?dashboard.data:null};render();try{const data=await api('/api/dashboard?workspace_id='+encodeURIComponent(S.workspace.id));if(gen!==generation||state().S.workspace.id!==S.workspace.id)return;dashboard.data=data;dashboard.loadedAt=Date.now();}catch(e){dashboard.error=e.message;}finally{if(gen===generation){dashboard.loading=false;if(state().ui.view==='dashboard')render();}}}
 function renderDashboard(){const {S,ui}=state();return renderWorkbench({S,ui,dashboard,esc,icon,avatar,systemArt});}

 return {clearSecrets:()=>{secrets={current:'',next:'',confirm:''};},open,modal,input,avatarInput,action,afterRender,reset,loadDashboard,renderDashboard};
}
function deviceName(ua){if(!ua)return '浏览器会话';const os=ua.includes('iPhone')?'iPhone':ua.includes('iPad')?'iPad':ua.includes('Android')?'Android':ua.includes('Mac')?'Mac':ua.includes('Windows')?'Windows':ua.includes('Linux')?'Linux':'设备';const browser=ua.includes('Edg/')?'Edge':ua.includes('Chrome/')?'Chrome':ua.includes('Firefox/')?'Firefox':ua.includes('Safari/')?'Safari':'浏览器';return `${os} · ${browser}`;}
