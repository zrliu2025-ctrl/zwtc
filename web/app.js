import {audienceLabel,toggleRecipient} from './agent-audience.js';
import {printerChatCapability} from './printer-chat.js';
import {serviceApiUI} from './service-api.js';
import {studioUI} from './agent-studio.js';
import {managedSetup} from './agent-llm-ui.js';
import {channelLabel} from './channel-label.js';
import {createCompanionUI} from './companion-ui.js';
import {createChatAttachments} from './chat-attachments.js';
import {renderOfficeTeamLinks} from './office-team-ui.js';
import {renderCollaborationLinks} from './collaboration-ui.js';
import {createAuthFlow,chooseAuthMode,advanceAuthFlow,editAuthField,backAuthFlow,rememberAuthInput,recoverAuthSession,authCredentials,authInput,authVisual,authScenes as authSceneStates} from './auth-flow.js';
import {createAuthConversationUI} from './auth-conversation.js';
import {createAuthRequest} from './auth-request.js';
import {timelineEntries,quoteExcerpt,formatMessageText} from './chat-presentation.js';
import {mergeById,taskQuery,readDrafts,validationMessage} from './office-state.js';
import {createVoiceUI} from './voice-input.js';
import {createPeopleUI} from './people-ui.js';
import {createOfficeUI} from './office-ui.js';
import {adaptTask,taskAction,taskBucket,taskPercent} from './task-model.js';
import {createTaskCenterUI} from './task-center-ui.js';
import {newAgentDraft,newCapability,validateAgentBasics,manifestFromDraft,draftFromManifest} from './agent-form.js';
import {createAgentSetupUI} from './agent-setup-ui.js';
import {findAgentMentions,withoutAgentMentions} from './chat-input.js';
const paths={
 mail:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
 eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 eyeoff:'<path d="m3 3 18 18M10.6 5.1c.5-.1.9-.1 1.4-.1 6.5 0 10 7 10 7a19 19 0 0 1-3.2 4.2M6 6.3A19 19 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5-1.4M10 10a3 3 0 0 0 4 4"/>',

 chat:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>',
 tasks:'<rect x="5" y="4" width="15" height="17" rx="3"/><path d="M9 4V2m7 2V2M9 10l1.5 1.5L13 9m-4 7 1.5 1.5L13 15m3-5h1m-1 6h1"/>',
 agents:'<rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M2 11v5m20-5v5M9 16h6"/><circle cx="8.5" cy="12" r=".8"/><circle cx="15.5" cy="12" r=".8"/>',
 resources:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 14v7M14 17.5h7"/>',
 settings:'<path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h4l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z"/><circle cx="11" cy="12" r="3"/>',
 search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',chevron:'<path d="m8 10 4 4 4-4"/>',right:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 edit:'<path d="m16 3 5 5-12 12H4v-5L16 3Zm-3 3 5 5"/>',
 spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Zm8-1 .6 1.4L22 4l-1.4.6L20 6l-.6-1.4L18 4l1.4-.6L20 2Z"/>',
 research:'<path d="M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4"/><circle cx="11" cy="11" r="3"/><path d="m13.5 13.5 3 3"/>',
 pen:'<path d="m15 4 5 5-10 10-6 1 1-6L15 4Zm-2 2 5 5M5 15l4 4"/>',
 printer:'<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/><path d="M17 11h1"/>',
 receipt:'<path d="m5 3 3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 6h6m-6 4h6m-6 4h3"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18m-13 4h2m4 0h2"/>',
 code:'<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 20"/>',
 database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
 group:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m2 5a5 5 0 0 1 3 4v2"/>',
 file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6M8 13h8m-8 4h6"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
 check:'<path d="m5 12 4 4L19 6"/>',doublecheck:'<path d="m2 12 4 4L16 6m-5 10 3 3L24 9"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 panel:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/>',
 archive:'<rect x="3" y="3" width="18" height="5" rx="1.5"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-10 5h6"/>',
 pin:'<path d="m16 3 5 5-3 1-4 5-1 4-7-7 4-1 5-4 1-3Zm-6 12-7 7"/>',
 at:'<circle cx="12" cy="12" r="4"/><path d="M16 8v5c0 3 5 3 5-1a9 9 0 1 0-3 6.7"/>',
 clip:'<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L14 3a3.5 3.5 0 0 1 5 5l-9.5 9.5a2 2 0 0 1-3-3L15 6"/>',
 smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 3 4 3 4-3 4-3M8.5 8.5h.1m6.9 0h.1"/>',
 send:'<path d="m21 3-7 18-4-7-7-4L21 3Zm0 0L10 14"/>',
 share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/>',
 plug:'<path d="M8 3v5m8-5v5M6 8h12v4a6 6 0 0 1-12 0V8Zm6 10v4"/>',
 shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
 copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/>',
 star:'<path d="m12 3 2.8 5.7L21 9.6l-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9L12 3Z"/>',
 pause:'<path d="M8 5v14M16 5v14"/>',play:'<path d="m7 4 14 8-14 8V4Z"/>',
 list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
 board:'<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="5" height="13" rx="1"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 monitor:'<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 22h8m-4-5v5"/>',
 upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-12 9a3 3 0 0 0 6 0"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
 moon:'<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>',
 refresh:'<path d="M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5m-4 9a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
 loader:'<path d="M21 12a9 9 0 1 1-9-9"/>',
 terminal:'<rect x="2" y="3" width="20" height="18" rx="3"/><path d="m6 8 4 4-4 4m7 0h5"/>',
 folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
 link:'<path d="m10 14 4-4m-7 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m2 10a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01"/>'
};
paths.mic='<rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>';paths.stop='<rect x="6" y="6" width="12" height="12" rx="2"/>';paths.phone='<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>';
paths.reply='<path d="m9 6-4 4 4 4m-4-4h9a6 6 0 0 1 6 6v3"/>';
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.agents}</svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brandMark=()=>'<span class="brand-symbol"><img src="/brand/zhiwu-mark.png" alt="" aria-hidden="true"></span>';
const uid=p=>p+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6);
const timeNow=()=>new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'});
let preferences={theme:'light'};try{preferences={...preferences,...JSON.parse(localStorage.getItem('zhiwu-ui-preferences')||'{}')};}catch{}
let S={user:null,workspace:null,users:[],agents:[],chats:[],tasks:[],settings:preferences,resources:[]};
let humans={};let ui={loading:true,authMode:'local',authError:'',authErrorCode:'',authConnectionError:false,authBusy:false,authSocialBusy:'',authSocialNotice:'',authProviders:[{id:'wechat',label:'微信',enabled:false},{id:'google',label:'Google',enabled:false},{id:'apple',label:'Apple',enabled:false}],authFlow:createAuthFlow(),authFocused:false,authFocusInput:false,authComposing:false,authPreview:new URLSearchParams(location.search).get('login')==='preview',authSessionUser:null,authShowPassword:false,view:'chat',workspaceId:sessionStorage.getItem('zhiwu-active-workspace')||'',chatId:null,taskId:null,inspector:false,sidebarMode:'chats',replyTargets:{},openingContact:'',inspectorTab:'task',mobileChat:false,modal:null,focusModal:false,drafts:{},pendingSend:null,sending:false,chatSearch:'',chatFilter:'all',archiveOpen:false,inspectorTaskFilter:'all',messageAway:false,newMessages:0,agentSearch:'',taskSearch:'',agentTab:'mine',agentFilter:'all',taskFilter:'all',taskLayout:'list',taskChatFilter:'',taskMine:false,taskSort:'updated',mentionOpen:false,mentionQuery:'',mentionIndex:0,forceScroll:true,connection:'connecting',switching:false,error:''};
const readCursors=new Map(),networkChats=new Map(),messageScrolls=new Map(),taskScrolls=new Map(),workbenchScrolls=new Map();
let networkEpoch=0;
let feed=null,refreshTimer,toastTimer,refreshSequence=0,appliedSequence=0;
const agent=id=>S.agents.find(a=>a.id===id),task=id=>S.tasks.find(t=>t.id===id),chatById=id=>S.chats.find(c=>c.id===id),person=id=>humans[id]||agent(id)||{name:'成员',color:'#8298ad'};
const isArchived=id=>!!S.conversationPreferences?.[id]?.archived;
const currentChat=()=>chatById(ui.chatId);
const realId=id=>id==='me'?S.user.id:id,localId=id=>id===S.user?.id?'me':id;
const statusNames={queued:'等待领取',running:'进行中',waiting_input:'待补充',waiting_approval:'待审批',waiting_external:'等待外部结果',paused:'已暂停',completed:'已完成',canceled:'已取消',rejected:'已拒绝',failed:'执行失败'};
const categories=[['all','全部'],['personal','个人助理'],['model','模型能力'],['business','业务服务'],['admin','行政秘书'],['professional','专业专家'],['device','设备 Agent']];
const clock=value=>new Date(value).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false});
async function api(path,{method='GET',body,signal}={}){let response;try{response=await fetch(path,{method,signal,credentials:'same-origin',headers:{'x-zhiwu-client':'web',...(body!==undefined&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});}catch{const error=new Error('暂时无法连接服务，请恢复连接后重试；未发送内容已保留。');error.code='NETWORK_ERROR';throw error;}let value;try{value=await response.json();}catch{throw new Error(`服务未返回 JSON（HTTP ${response.status}）`);}if(!response.ok){const error=new Error((value.error?.message||`HTTP ${response.status}`)+(Array.isArray(value.error?.details)?'：'+validationMessage(value.error.details):''));error.code=value.error?.code;error.status=response.status;error.details=value.error?.details;if(response.status===401){feed?.close();ui.loading=false;sessionExpired();}throw error;}return value;}
const authApi=createAuthRequest(api);
function clearAuthFeedback(){ui.authError='';ui.authErrorCode='';ui.authConnectionError=false;ui.authSocialNotice='';}
function navigateAuth(change){if(ui.authBusy||ui.authSocialBusy)return;const input=authInput(ui.authFlow),field=input&&document.getElementById(input.id);if(field)rememberAuthInput(ui.authFlow,field.value);if(!change(ui.authFlow))return;if(field)field.value='';clearAuthFeedback();ui.authShowPassword=false;ui.authComposing=false;ui.authFocused=false;ui.authFocusInput=true;render();}
function adapt(data){const map=id=>id===data.user.id?'me':id;humans={};for(const u of data.users)humans[map(u.id)]={id:map(u.id),name:map(u.id)==='me'?'我':u.name,displayName:u.name,initial:u.name.slice(0,1),department:u.department,jobTitle:u.job_title,avatarUrl:u.avatar_url,color:u.kind==='agent'?'#8298ad':map(u.id)==='me'?'#7394bd':'#a192bd'};
 for(const u of data.users){
  if(u.kind!=='agent'||!u.id.startsWith('pet_'))continue;
  const owner=data.users.find(member=>member.id===u.id.slice(4));
  if(owner)humans[u.id].name=humans[u.id].displayName=owner.id===data.user.id?'我的小智':owner.name+'的小智';
 }
 const agents=data.agents.map(a=>({id:a.id,name:a.name,description:a.description,version:a.version,key:a.agent_key,scope:a.scope,sharedTemplate:!!a.is_shared_template,owned:a.owner_id===data.user.id,provider:a.owner_id===data.user.id?'我':a.provider,groups:a.groups||[],installed:data.installations.includes(a.id),enabled:!!a.enabled,modelName:a.model_name,status:a.enabled&&(['embedded','managed_llm','studio','service_api'].includes(a.runtime)||a.last_seen_at>Date.now()-90000)?'online':'offline',connectionLabel:!a.enabled?'已停用':a.runtime==='service_api'?'服务已接入':['managed_llm','studio'].includes(a.runtime)?'托管在线':a.runtime==='embedded'?'内置扩展':a.last_seen_at>Date.now()-90000?'已连接':'等待连接',protocol:a.runtime==='service_api'?'HTTP 服务':a.runtime==='studio'?'自定义 Agent':a.runtime==='managed_llm'?'托管大模型':a.runtime==='embedded'?'内置扩展':'SDK 轮询接入',runtime:a.runtime,manifest:a.manifest,capabilities:a.manifest.capabilities||[],skills:(a.manifest.capabilities||[]).map(c=>c.name),category:a.metadata.category||'business',role:categories.find(c=>c[0]===a.metadata.category)?.[1]||a.metadata.category||'通用能力',color:a.metadata.color||'#8298ad',icon:a.metadata.icon||'agents'}));
 const fresh=data.tasks.slice().reverse().map(adaptTask),allowed=new Set(data.conversations.map(c=>c.id));const tasks=[...(S.workspace?.id===data.workspace.id?S.tasks.filter(t=>allowed.has(t.chatId)&&!fresh.some(n=>n.id===t.id)):[]),...fresh.map(t=>{const old=S.tasks.find(o=>o.id===t.id);if(old?.events.length>t.events.length)t.events=[...new Map([...old.events,...t.events].map(e=>[e.key,e])).values()].sort((a,b)=>(a.seq||0)-(b.seq||0));return t;})];
 const chats=data.conversations.map(c=>{const cached=S.workspace?.id===data.workspace.id?S.chats.find(old=>old.id===c.id)?.messages||[]:[];const earliest=c.messages[0]?.seq??Infinity;const other=c.members.find(id=>id!==data.user.id);return {id:c.id,name:c.name,isOwner:c.owner_id===data.user.id,taskCounts:c.task_counts,createdAt:c.created_at,historyExhausted:S.workspace?.id===data.workspace.id&&!!S.chats.find(old=>old.id===c.id)?.historyExhausted,kind:c.kind==='direct'?(agents.some(a=>a.id===other)?'direct':'person'):'group',agentId:c.kind==='direct'&&agents.some(a=>a.id===other)?other:null,personId:c.kind==='direct'&&!agents.some(a=>a.id===other)?map(other):null,members:c.members.map(map),icon:'group',color:'#7099cd',unread:c.unread,messages:[...cached.filter(m=>m.seq<earliest),...c.messages.map(m=>({id:m.id,seq:m.seq,sender:m.sender_id?map(m.sender_id):'system',text:m.text,time:clock(m.created_at),createdAt:m.created_at,sources:m.metadata.sources||[],taskIds:m.metadata.task_ids||[],artifactTaskId:m.metadata.artifact_task_id,fileIds:m.metadata.file_ids||[],files:m.metadata.files||[],replyTo:adaptReply(m.metadata.reply_to,map)}))]};});
 const previousChat=chatById(ui.chatId);
 const sameWorkspace=S.workspace?.id===data.workspace.id;
 if(sameWorkspace){
  for(const old of S.chats){
   if(allowed.has(old.id))continue;
   historyWindows.delete(old.id);messageScrolls.delete(old.id);readCursors.delete(old.id);
   delete ui.drafts[old.id];delete ui.replyTargets[old.id];delete ui.draftFiles?.[old.id];delete ui.humanMentions?.[old.id];
   if(ui.modal?.cid===old.id)ui.modal=null;
   if(ui.pendingSend?.cid===old.id)ui.pendingSend=null;
   persistDrafts();
  }
 }
 applyPreferences(data.user_preferences);
 S={...S,user:data.user,serviceApiEnabled:!!data.service_api_enabled,managedLlmEnabled:!!data.managed_llm_enabled,personalEnabled:!!data.personal_enabled,conversationPreferences:data.conversation_preferences||{},bookmarks:data.bookmarked_messages||[],workspace:data.workspace,role:data.role,users:data.users,agents,tasks,chats,taskCounts:data.task_counts,cursor:data.cursor,authMode:data.auth_mode,resources:agents.filter(a=>a.category==='device')};ui.authMode=data.auth_mode;ui.workspaceId=data.workspace.id;sessionStorage.setItem('zhiwu-active-workspace',ui.workspaceId);
 if(ui.archiveOpen&&!chats.some(c=>isArchived(c.id)))ui.archiveOpen=false;
 const removed=previousChat&&sameWorkspace&&!allowed.has(previousChat.id);
 if(!allowed.has(ui.chatId)){
  ui.chatId=chats.find(c=>!isArchived(c.id))?.id||null;
  if(removed){voiceUI.cancel();ui.mobileChat=false;ui.inspector=false;ui.mentionOpen=false;ui.newMessages=0;ui.modal=null;}
 }
 if(!task(ui.taskId)||task(ui.taskId).chatId!==ui.chatId&&ui.view==='chat')ui.taskId=tasks.filter(t=>t.chatId===ui.chatId).at(-1)?.id||null;
}
async function refresh(){
 if(!S.user&&!ui.loading)return;
 const sequence=++refreshSequence,epoch=networkEpoch;
 try {
  let data;
  try {data=await api('/api/bootstrap'+(ui.workspaceId?'?workspace_id='+encodeURIComponent(ui.workspaceId):''));}
  catch(e){if(epoch!==networkEpoch)return;if(e.status!==404||!ui.workspaceId||ui.switching)throw e;ui.workspaceId='';data=await api('/api/bootstrap');}
  if(epoch!==networkEpoch||sequence<appliedSequence)return;
  if(S.user&&data.user.id!==S.user.id){sessionExpired();return;}appliedSequence=sequence;adapt(data);restoreDrafts();ui.loading=false;ui.switching=false;ui.error='';markVisibleRead();render();
  if(!feed||feed.workspaceId!==ui.workspaceId)connectFeed();officeUI.load();peopleUI.loadDashboard(true);if(ui.view==='tasks'&&ui.taskSection!=='work')loadTaskPage(false);
 }catch(e){
  if(epoch!==networkEpoch||sequence<appliedSequence)return;
  ui.loading=false;ui.error=e.message;
  if(ui.switching){ui.switching=false;ui.workspaceId=S.workspace.id;connectFeed();}
  render();
 }
}
async function activateNetwork(workspaceId){
 if(ui.sending){toast('消息正在发送，请稍后切换频道');return;}
 if(workspaceId===S.workspace.id){ui.modal=null;render();return;}
 voiceUI.cancel();peopleUI.reset();networkChats.set(S.workspace.id,ui.chatId);persistDrafts();ui.taskPage=null;officeUI.reset();networkEpoch++;clearTimeout(refreshTimer);feed?.close();feed=null;
 ui.workspaceId=workspaceId;ui.chatId=networkChats.get(workspaceId)||null;ui.taskId=null;ui.modal=null;ui.switching=true;
 ui.chatSearch='';ui.chatFilter='all';ui.archiveOpen=false;ui.inspectorTaskFilter='all';ui.agentSearch='';ui.taskSearch='';ui.taskChatFilter='';ui.taskMine=false;ui.taskFilter='all';ui.mentionOpen=false;ui.connection='connecting';document.activeElement?.blur();render();
 await refresh();
}
function markVisibleRead(){const c=currentChat();if(!c||ui.view!=='chat'||(innerWidth<=720&&!ui.mobileChat)||document.hidden||historyWindows.has(c.id))return;const seq=c.messages.at(-1)?.seq||0;c.unread=0;if(seq<=(readCursors.get(c.id)||0))return;readCursors.set(c.id,seq);api(`/api/conversations/${c.id}/read`,{method:'POST',body:{}}).catch(()=>readCursors.delete(c.id));}
function scheduleRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),140);}
let connectionTimer,renewUntil=0;
function connectFeed(){feed?.close();clearTimeout(connectionTimer);const stream=new EventSource('/api/events?workspace_id='+encodeURIComponent(ui.workspaceId)+'&cursor='+S.cursor);stream.workspaceId=ui.workspaceId;feed=stream;stream.addEventListener('ready',()=>{if(feed!==stream)return;clearTimeout(connectionTimer);const changed=ui.connection!=='connected';ui.connection='connected';if(changed)render();if(ui.error)refresh();});stream.addEventListener('auth-required',()=>{if(feed===stream)sessionExpired();});stream.addEventListener('renew',()=>{renewUntil=Date.now()+4000;});stream.addEventListener('change',()=>{if(feed===stream)scheduleRefresh();});stream.onerror=()=>{if(feed!==stream)return;clearTimeout(connectionTimer);connectionTimer=setTimeout(()=>{if(feed!==stream||Date.now()<renewUntil)return;ui.connection='reconnecting';render();},2800);};}
async function boot(){try{const session=await authApi('/api/session');ui.authMode=session.auth_mode;ui.authProviders=session.login_providers||ui.authProviders;readSocialReturn();ui.authFlow=createAuthFlow(session.setup_required?'register':'login');ui.authSessionUser=session.user||null;if(ui.authPreview){ui.loading=false;render();return;}if(session.authenticated){ui.loading=false;await resumeAuthSession(session.user);}else{ui.loading=false;render();}}catch(e){ui.loading=false;ui.authError=e.message;ui.authErrorCode=e.code||'';ui.authConnectionError=true;render();}}
function toast(message){clearTimeout(toastTimer);document.getElementById('toast-root').innerHTML=`<div class="toast">${icon('check')}<span>${esc(message)}</span></div>`;toastTimer=setTimeout(()=>document.getElementById('toast-root').innerHTML='',3000);}
const systemIcons={member:'user-member',admin:'user-admin',assistant:'agent-assistant',model:'agent-model',text:'agent-text',outline:'agent-outline',device:'agent-device',team:'group-team',project:'group-project',network:'system-network',task:'system-task',resource:'system-resource',guide:'system-guide',settings:'system-settings'};
function systemArt(name,cls=''){const file=systemIcons[name]||systemIcons.assistant,base='/brand/system-icons/'+file,revision=['guide','settings'].includes(name)?'platform-3d-utilities-v1':'platform-3d-v1';return `<img class="system-art ${cls}" src="${base}.png?v=${revision}" srcset="${base}.png?v=${revision} 1x, ${base}@2x.png?v=${revision} 2x" alt="" decoding="async" draggable="false">`;}
function agentArt(a){return a.category==='device'?'device':a.category==='model'?'model':a.icon==='research'?'text':['pen','list','tasks'].includes(a.icon)?'outline':'assistant';}
function avatar(id,size=''){
 if(id===personalAlias.id||id?.startsWith('pet_'))return `<span class="avatar art-avatar agent ${size}"><img class="system-art" src="/brand/zhiwu-assistant.png" alt="" draggable="false"></span>`;
 const a=person(id),isAgent=!!agent(id),art=isAgent?agentArt(a):id==='me'&&['owner','admin'].includes(S.role)?'admin':'member';
 if(!isAgent&&a.avatarUrl)return `<span class="avatar custom-avatar ${size}" title="${esc(a.displayName||a.name)}"><img src="${esc(a.avatarUrl)}" alt=""></span>`;
 return `<span class="avatar art-avatar ${isAgent?'agent':'person'} ${a.status==='offline'?'offline':''} ${size}" title="${esc(a.displayName||a.name)}">${systemArt(art)}</span>`;
}
function chatAvatar(c){if(c.agentId)return avatar(c.agentId);if(c.personId)return avatar(c.personId);return `<span class="avatar art-avatar group-avatar">${systemArt(c.name.includes('团队')||c.name.includes('部门')?'team':'project')}</span>`;}
function chatTasks(c=currentChat()){return c?S.tasks.filter(t=>t.chatId===c.id):[];}
function callableAgent(a,c=currentChat()){return a?.enabled&&(a.owned||a.scope!=='groups'||a.groups.includes(c?.id));}
function activeTask(t){return ['queued','running','paused'].includes(t.status)||t.status.startsWith('waiting');}
function taskProgress(t){return taskPercent(t);}
function progressBar(t){const value=taskProgress(t);return `<div class="progress-track ${value===null&&t.status==='running'?'indeterminate':''}" role="progressbar" aria-label="任务进度" aria-valuemin="0" aria-valuemax="100" ${value!==null?`aria-valuenow="${value}"`:`aria-valuetext="${esc(statusNames[t.status])}"`}><div class="progress-fill ${t.status==='completed'?'done':''}" style="width:${value??0}%"></div></div>`;}
function statusBadge(status){const color=status==='completed'?'green':['running','queued'].includes(status)?'blue':status.startsWith('waiting')?'orange':status==='failed'?'red':'';return `<span class="badge ${color}">${status==='running'?icon('loader','spinner'):status==='completed'?icon('check'):''}${esc(statusNames[status]||status)}</span>`;}
const iconButton=(name,action,label,extra='')=>`<button class="icon-button" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${icon(name)}</button>`;
const systemArtButton=(name,action,label)=>`<button class="icon-button utility-button" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${systemArt(name,'utility-art')}</button>`;
const btn=(label,action,extra='',primary=false)=>`<button class="btn ${primary?'primary':''}" data-action="${action}" ${extra}>${label}</button>`;
function renderText(value){const matches=findAgentMentions(value,[...mentionCatalog(),...Object.values(humans)]);let result='',cursor=0;for(const m of matches){result+=esc(value.slice(cursor,m.start))+`<span class="mention">${esc(value.slice(m.start,m.end))}</span>`;cursor=m.end;}return result+esc(value.slice(cursor));}
function renderWorkspaceShell(){
 const waiting=S.taskCounts?.waiting??S.tasks.filter(t=>taskBucket(t)==='waiting').length;
 return `<div class="app"><header class="topbar"><span class="brand">${brandMark()}智物</span><span class="top-separator"></span><button class="workspace-switch" data-action="workspace" aria-label="切换频道，当前 ${esc(channelLabel(S.workspace))}" aria-haspopup="dialog" aria-expanded="${ui.modal?.type==='workspace'}" title="切换频道 · 一个频道，一个独立网络">${icon('globe')}<span class="workspace-name"><small>当前频道 · 切换组织</small><strong class="channel-heading">${channelHeading(S.workspace)}</strong></span>${icon('chevron')}</button><span class="topbar-spacer"></span><button class="global-search" data-action="search">${icon('search')}<span>搜索消息、Agent 和任务</span><kbd>⌘ K</kbd></button><span class="connection-indicator"><span class="dot ${ui.connection==='connected'?'':'offline'}"></span>${ui.connection==='connected'?'已连接':'正在重连'}</span>${iconButton('bell','notifications','通知与待办',officeUI.unread()?`data-count="${officeUI.unread()>99?'99+':officeUI.unread()}"`:'')}<button class="profile-button" data-action="settings" aria-label="个人设置">${avatar('me','sm')}</button></header>${ui.error?`<div class="connection-error" role="alert">${esc(ui.error)}<button data-action="refresh">重新连接</button></div>`:''}<div class="app-body"><nav class="rail" aria-label="主导航">${[['dashboard','network','工作台'],['chat','project','会话'],['agents','assistant','Agent'],['tasks','task','任务'],['resources','resource','资源']].map(([v,art,label])=>`<button class="rail-button ${ui.view===v?'active':''}" data-action="nav" data-view="${v}" aria-label="${label}" ${ui.view===v?'aria-current="page"':''}>${systemArt(art)}<span>${label}</span>${v==='tasks'&&waiting?`<span class="nav-count">${waiting}</span>`:''}</button>`).join('')}<span class="rail-spacer"></span><button class="rail-button rail-settings" data-action="help">${systemArt('guide','utility-art')}<span>接入指南</span></button><button class="rail-button rail-settings" data-action="settings">${systemArt('settings','utility-art')}<span>设置</span></button></nav><div class="view ${ui.mobileChat?'mobile-chat':''}">${ui.view==='chat'?renderChat():ui.view==='agents'?renderAgents():ui.view==='tasks'?renderTasks():ui.view==='dashboard'?peopleUI.renderDashboard():renderResources()}${ui.inspector&&(ui.view==='chat'||ui.view==='tasks'&&task(ui.taskId))?`<button class="inspector-scrim" data-action="close-inspector" aria-label="关闭协作详情"></button>${ui.view==='tasks'?taskUI.inspector():renderInspector()}`:''}</div></div></div>`;
}
function applyPreferences(value){if(!value)return;S.settings={...value};localStorage.setItem('zhiwu-ui-preferences',JSON.stringify(S.settings));applyTheme();}
function sessionExpired(){persistDrafts();attachments.clearLocal();networkEpoch++;feed?.close();feed=null;voiceUI.cancel();peopleUI.reset();officeUI.reset();ui.modal=null;ui.loading=false;ui.authBusy=false;ui.authFlow=createAuthFlow();ui.authSessionUser=null;ui.authError='登录已过期或已从其他设备退出，请重新登录。';S.user=null;render();}
function applyTheme(){document.documentElement.dataset.density=S.settings.density||'compact';document.documentElement.dataset.theme=S.settings.theme==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):S.settings.theme;}
let lastReaderMarkup;
function render(){companionUI.bind(!ui.loading&&S.user&&S.personalEnabled?S.user.id:null);const previousAuth=document.querySelector('.auth-dialogue'),previousAuthInput=previousAuth?.querySelector('.auth-conversation-input input'),keepAuthInput=previousAuth?.dataset.step===ui.authFlow.step&&previousAuth?.dataset.mode===ui.authFlow.mode&&!ui.authBusy&&!ui.authSocialBusy,authFieldValue=keepAuthInput?previousAuthInput?.value||'':'';const oldModal=document.querySelector('.modal'),modalKey=oldModal?.dataset.modalKey,modalScroll=oldModal?.querySelector('.modal-body')?.scrollTop||0,openDetails=[...document.querySelectorAll('details[id][open]')].map(el=>el.id);const active=document.activeElement,focusId=active?.id,selection=typeof active?.selectionStart==='number'?[active.selectionStart,active.selectionEnd]:null;const authScrollTop=document.querySelector('.auth-experience')?.scrollTop||0,oldTranscript=document.getElementById('auth-transcript'),authTranscriptTop=oldTranscript?.scrollTop||0,authTranscriptBottom=!oldTranscript||oldTranscript.scrollHeight-oldTranscript.scrollTop-oldTranscript.clientHeight<35;const previous=document.getElementById('messages'),scrollTop=previous?.scrollTop||0,nearBottom=!previous||previous.scrollHeight-scrollTop-previous.clientHeight<80;
 if(previous){messageScrolls.set(previous.dataset.chatId,{top:scrollTop,bottom:nearBottom});if(previous.dataset.chatId===ui.chatId&&!nearBottom){ui.newMessages+=currentChat()?.messages.filter(m=>m.seq>Number(previous.dataset.lastSeq||0)).length||0;}}
 const oldWorkbench=document.getElementById('workbench-scroll');if(oldWorkbench)workbenchScrolls.set(oldWorkbench.dataset.workspaceKey,oldWorkbench.scrollTop);const oldTaskResults=document.getElementById('task-results');if(oldTaskResults)taskScrolls.set(oldTaskResults.dataset.scrollKey,{top:oldTaskResults.scrollTop,left:oldTaskResults.scrollLeft});const panelScroll=document.querySelector('.inspector-body')?.scrollTop||0,listScroll=document.getElementById('chat-list')?.scrollTop||0;applyTheme();
 if(ui.loading||!S.user){const existingCard=document.querySelector('.auth-experience .auth-card');
 if(existingCard){existingCard.outerHTML=renderAuthForm();updateAuthScene();syncAuthTheme();}
 else document.getElementById('app').innerHTML=renderAuth();
 document.getElementById('modal-root').innerHTML='';const authCaption=document.querySelector('.auth-form-caption');if(authCaption)authCaption.innerHTML=icon('spark')+(ui.authPreview?'对话式登录 · 本地预览':'一起，把事情做好。')+(ui.authPreview&&ui.authSessionUser&&!ui.authFlow.user?'<button data-action="auth-preview-return" '+(ui.authBusy||ui.authSocialBusy?'disabled':'')+'>返回工作台</button>':'');const authPage=document.querySelector('.auth-experience');if(authPage)authPage.scrollTop=authScrollTop;if(focusId){const el=document.getElementById(focusId);if(el){el.focus({preventScroll:true});if(selection&&el.setSelectionRange)try{el.setSelectionRange(...selection);}catch{}}}const restoredAuthInput=document.querySelector('.auth-conversation-input input');if(restoredAuthInput&&keepAuthInput)restoredAuthInput.value=authFieldValue;const transcript=document.getElementById('auth-transcript');if(transcript)transcript.scrollTop=ui.authFocusInput||authTranscriptBottom?transcript.scrollHeight:authTranscriptTop;updateAuthScene();if(ui.authFocusInput){ui.authFocusInput=false;authUI.focusInput();}return;}
 document.getElementById('app').innerHTML=renderWorkspaceShell();const nextWorkbench=document.getElementById('workbench-scroll');if(nextWorkbench)nextWorkbench.scrollTop=workbenchScrolls.get(nextWorkbench.dataset.workspaceKey)||0;
 if(ui.switching)document.getElementById('app').insertAdjacentHTML('beforeend',`<div class="network-transition" role="status">${icon('loader','spinner')}<span>正在切换频道…</span></div>`);
 const studioScroll=['.studio-transcript','.studio-catalog','.studio-chain-pop'].map(selector=>[selector,oldModal?.querySelector(selector)?.scrollTop||0]);
 const modalRoot=document.getElementById('modal-root'),markup=renderModal();
 // A chat event must not remount an active PDF frame or reset its page and zoom.
 if(!oldModal?.classList.contains('pdf-reading-dialog')||lastReaderMarkup!==markup)modalRoot.innerHTML=markup;
 if(oldModal?.classList.contains('studio-modal'))for(const [selector,top] of studioScroll){const box=modalRoot.querySelector(selector);if(box)box.scrollTop=top;}
 lastReaderMarkup=modalRoot.querySelector('.pdf-reading-dialog')?markup:null;
 const nextModal=document.querySelector('.modal'),nextModalBody=nextModal?.querySelector('.modal-body');if(oldModal&&nextModal){nextModal.style.animation='none';nextModal.parentElement.style.animation='none';}if(nextModalBody&&nextModal.dataset.modalKey===modalKey&&!ui.resetModalScroll)nextModalBody.scrollTop=modalScroll;ui.resetModalScroll=false;for(const id of openDetails){const detail=document.getElementById(id);if(detail)detail.open=true;}const messages=document.getElementById('messages');if(messages){const saved=messageScrolls.get(messages.dataset.chatId);messages.scrollTop=ui.forceScroll||!saved||saved.bottom?messages.scrollHeight:saved.top;ui.messageAway=messages.scrollHeight-messages.scrollTop-messages.clientHeight>=80;}ui.forceScroll=false;syncComposer();peopleUI.afterRender();if(messages&&!ui.messageAway)messages.scrollTop=messages.scrollHeight;syncLatestButton();const inspectorBody=document.querySelector('.inspector-body');if(inspectorBody)inspectorBody.scrollTop=ui.resetInspectorScroll?0:panelScroll;ui.resetInspectorScroll=false;const taskResults=document.getElementById('task-results'),savedTaskScroll=taskScrolls.get(taskResults?.dataset.scrollKey);if(taskResults&&savedTaskScroll){taskResults.scrollTop=savedTaskScroll.top;taskResults.scrollLeft=savedTaskScroll.left;}const list=document.getElementById('chat-list');if(list)list.scrollTop=listScroll;if(focusId){const el=document.getElementById(focusId);if(el){el.focus({preventScroll:true});if(selection&&el.setSelectionRange)try{el.setSelectionRange(...selection);}catch{}}}if(ui.focusInspector){ui.focusInspector=false;document.querySelector('.inspector [data-action="close-inspector"]')?.focus({preventScroll:true});}if(ui.focusModal){ui.focusModal=false;requestAnimationFrame(()=>(document.querySelector('.modal [autofocus]')||document.querySelector('.modal input[type=radio]:checked')||document.querySelector('.modal input:not([readonly])')||document.querySelector('.modal button'))?.focus({preventScroll:true}));}
}
function socialBrand(provider){
 const paths={
  wechat:'<path fill="currentColor" d="M8.7 3C4.1 3 1 5.5 1 8.5c0 1.7 1 3.2 2.7 4.2l-.7 2.2 2.6-1.3c.9.3 1.9.5 3 .5h.5a6.5 6.5 0 0 1-.3-1.8c0-3 2.9-5.5 6.6-5.6C14.4 4.5 11.8 3 8.7 3Zm-2.5 3.2a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm5 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z"/><path fill="currentColor" d="M16 8c-3.8 0-6.8 2.1-6.8 4.8s3 4.9 6.8 4.9c.8 0 1.6-.1 2.3-.3l2.4 1.2-.6-2c1.6-.9 2.7-2.3 2.7-3.8C22.8 10.1 19.8 8 16 8Zm-2.3 2.8a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Zm4.6 0a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Z"/>',
  google:'<path fill="#4285F4" d="M22.56 12.25c0-.73-.06-1.42-.19-2.09H12v3.96h5.92c-.26 1.28-1.02 2.36-2.15 3.08v2.56h3.47c2.03-1.87 3.32-4.64 3.32-7.51Z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.67l-3.47-2.69c-.98.66-2.24 1.06-3.81 1.06-2.86 0-5.29-1.93-6.16-4.53H2.26v2.77A11 11 0 0 0 12 23Z"/><path fill="#FBBC05" d="M5.84 14.17a6.6 6.6 0 0 1 0-4.34V7.06H2.26a11 11 0 0 0 0 9.88l3.58-2.77Z"/><path fill="#EA4335" d="M12 5.3c1.62 0 3.06.56 4.21 1.64l3.14-3.14A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.74 6.06l3.58 2.77C6.71 7.23 9.14 5.3 12 5.3Z"/>',
  apple:'<path fill="currentColor" d="M17.05 12.54c.02 3.08 2.7 4.1 2.73 4.12-.02.07-.43 1.47-1.42 2.92-.86 1.25-1.75 2.5-3.16 2.52-1.38.03-1.83-.82-3.41-.82-1.58 0-2.08.8-3.39.85-1.36.05-2.4-1.36-3.26-2.61-1.77-2.56-3.12-7.25-1.3-10.41a5.05 5.05 0 0 1 4.29-2.59c1.34-.02 2.6.91 3.42.91.82 0 2.36-1.12 3.97-.95.67.03 2.55.27 3.75 2.03-.1.06-2.24 1.31-2.22 4.03ZM14.46 4.74c.72-.87 1.2-2.08 1.07-3.29-1.04.04-2.3.69-3.05 1.56-.67.77-1.25 2-1.09 3.18 1.16.09 2.35-.6 3.07-1.45Z"/>'
 };
 return `<svg class="social-brand social-brand-${provider}" viewBox="0 0 24 24" aria-hidden="true">${paths[provider]||''}</svg>`;
}
function readSocialReturn(){
 const url=new URL(location.href),code=url.searchParams.get('auth_error');if(!code)return;
 const messages={oauth_cancelled:'已取消快捷登录，你可以重试或使用邮箱登录。',oauth_expired:'登录请求已过期，请重新发起快捷登录。',oauth_unavailable:'此快捷登录尚未开通，请先使用邮箱登录。',oauth_failed:'快捷登录未完成，请重试或使用邮箱登录。'};
 ui.authSocialNotice=messages[code]||messages.oauth_failed;url.searchParams.delete('auth_error');url.searchParams.delete('auth_provider');history.replaceState(null,'',url.pathname+url.search+url.hash);
}
function renderSocialLogin({showNotice=true}={}){
 const busy=ui.authBusy||!!ui.authSocialBusy;
 return `<section class="auth-social" aria-label="其他方式登录"><div class="auth-social-options">${ui.authProviders.filter(p=>p.enabled).map(p=>`<button type="button" class="auth-social-button ${p.enabled?'ready':'pending'}" data-action="social-login" data-provider="${p.id}" aria-label="${p.label}快捷登录${p.enabled?'':'（待开通）'}" title="${p.label}${p.id==='wechat'?'扫码登录':'账号登录'}${p.enabled?'':' · 待开通'}" ${busy?'disabled':''}>${ui.authSocialBusy===p.id?icon('loader','spinner'):socialBrand(p.id)}</button>`).join('')}</div>${ui.authProviders.some(p=>!p.enabled)?`<p class="auth-provider-note">${ui.authProviders.filter(p=>!p.enabled).map(p=>esc(p.label)).join('、')}快捷登录待开通</p>`:''}${showNotice&&ui.authSocialNotice?`<p class="auth-social-notice" role="status">${icon('help')}<span>${esc(ui.authSocialNotice)}</span></p>`:''}</section>`;
}
function renderAuthForm(){return authUI.render();}
function updateAuthScene(){authUI.sync({focused:ui.authFocused});}
function syncAuthTheme(){
 const button=document.querySelector('[data-action="auth-theme"]');if(!button)return;
 const dark=document.documentElement.dataset.theme==='dark';
 button.setAttribute('aria-label','切换到'+(dark?'浅色':'深色')+'外观');button.innerHTML=icon(dark?'sun':'moon');
}
function renderAuth(){
 const visual=authVisual(ui.authFlow,{busy:ui.authBusy,socialBusy:ui.authSocialBusy,error:ui.authError,focused:ui.authFocused}),scene=authSceneStates[visual],dark=document.documentElement.dataset.theme==='dark',form=renderAuthForm();
 return `<div class="auth-shell auth-experience" data-scene="${scene.scene}" data-auth-state="${visual}">
  <header class="auth-header"><a class="brand auth-brand" href="/" aria-label="智物首页">${brandMark()}<span>智物</span></a><div class="auth-header-tools"><span class="auth-header-caption">人 · Agent · 设备</span><button class="icon-button" data-action="auth-theme" aria-label="切换到${dark?'浅色':'深色'}外观" title="切换外观">${icon(dark?'sun':'moon')}</button></div></header>
  <main class="auth-layout"><div class="auth-form-column">${form}<div class="auth-form-caption">${ui.authPreview?icon('spark')+'对话式登录 · 本地预览':icon('spark')+'一起，把事情做好。'}${ui.authPreview&&ui.authSessionUser&&!ui.authFlow.user?'<button data-action="auth-preview-return" '+(ui.authBusy||ui.authSocialBusy?'disabled':'')+'>返回工作台</button>':''}</div></div>
   <section class="auth-story" aria-label="智物协作网络介绍">
    <div class="auth-story-copy"><span class="auth-eyebrow"><i></i>人与智能，共同协作</span><h2>让每一种智能，<br><span>都能一起工作。</span></h2><p>把人、Agent 与设备，连接成一个工作网络。</p></div>
    <div class="auth-visual" aria-hidden="true">
     <div class="auth-scene-glow"></div><div class="auth-scene-grid"></div>
     <svg class="auth-network-lines" viewBox="0 0 560 350" fill="none"><path class="auth-link auth-link-a" d="M115 168C165 168 155 255 280 270"/><path class="auth-link auth-link-b" d="M432 78C365 75 390 230 280 270"/><path class="auth-link auth-link-c" d="M470 266C435 315 356 297 280 270"/><ellipse cx="280" cy="270" rx="166" ry="53"/></svg>
     <div class="auth-platform"><span></span><span></span></div><div class="auth-robot-shadow"></div>
     <div class="auth-robot-actor"><img class="auth-assistant" src="/brand/zhiwu-assistant.png" alt="" decoding="async" fetchpriority="high" draggable="false"></div>
     <div class="auth-node auth-node-human"><span class="auth-node-icon">${icon('group')}</span><span><strong>人</strong><small>灵感与创造</small></span><i></i></div>
     <div class="auth-node auth-node-agent"><span class="auth-node-icon">${icon('agents')}</span><span><strong>Agent</strong><small>思考与执行</small></span><i></i></div>
     <div class="auth-node auth-node-device"><span class="auth-node-icon">${icon('printer')}</span><span><strong>设备</strong><small>感知与行动</small></span><i></i></div>
     <span class="auth-orbit-particle auth-particle-a"></span><span class="auth-orbit-particle auth-particle-b"></span><span class="auth-orbit-particle auth-particle-c"></span>
     <div class="auth-call-bubble"><span>@</span>每一种能力，都可连接${icon('spark')}</div>
    </div>
    <div class="auth-state-caption" aria-live="polite"><span class="auth-state-kicker"><i></i>与你一起，连接智能</span><h3 id="auth-state-title">${scene.title}</h3><p id="auth-state-description">${scene.description}</p></div>
   </section>
  </main>
  <footer class="auth-footer"><span>智物 · 让协作自然发生</span><span class="auth-footer-note"><span></span>一个频道，一个独立网络</span></footer>
 </div>`;
}
function renderChatRow(c){
 const last=c.messages.at(-1),running=chatTasks(c).filter(activeTask).length,draft=ui.drafts[c.id]?.trim()||(attachments.list(c.id).length?'[附件] '+attachments.list(c.id)[0].name:'');return `<div class="chat-row-wrap"><button class="chat-row ${S.conversationPreferences?.[c.id]?.muted?'muted':''} ${c.id===ui.chatId?'active':''}" data-action="chat" data-id="${c.id}" ${c.id===ui.chatId?'aria-current="true"':''}>${chatAvatar(c)}<span class="grow"><span class="chat-title"><h3>${esc(c.name)}</h3><span class="chat-flags">${S.conversationPreferences?.[c.id]?.pinnedAt?icon('pin'):''}${S.conversationPreferences?.[c.id]?.muted?icon('bell'):''}</span><time>${esc(last?.time||'')}</time></span><span class="chat-preview">${draft?'<span class="draft-label">草稿</span> '+esc(draft):last?esc((last.sender==='system'?'':person(last.sender).name+'：')+(last.text||((last.fileIds||[]).length?'[附件] '+(last.files?.[0]?.name||'文件'):''))):'发一条消息，开始共同协作'}</span>${running?`<span class="chat-activity">${icon('loader')} ${running} 个任务进行中</span>`:''}</span>${c.unread?`<span class="unread">${c.unread>99?'99+':c.unread}</span>`:''}</button><button class="chat-row-menu" data-action="people-chat-options" data-id="${esc(c.id)}" aria-label="${esc(c.name)}的会话设置" title="会话设置">${icon('more')}</button></div>`;
}
function renderChatsList(){
 const q=ui.chatSearch.trim().toLowerCase();
 const matches=S.chats.filter(c=>{
  const type=c.kind==='group'?'group':'direct';
  return (ui.chatFilter==='all'||ui.chatFilter===type)&&(!q||(c.name+' '+(c.messages.at(-1)?.text||'')).toLowerCase().includes(q));
 }).sort((a,b)=>(S.conversationPreferences?.[b.id]?.pinnedAt||0)-(S.conversationPreferences?.[a.id]?.pinnedAt||0)||Number(b.messages.at(-1)?.createdAt||b.createdAt||0)-Number(a.messages.at(-1)?.createdAt||a.createdAt||0));
 if(!matches.length)return `<div class="sidebar-empty">${icon('search')}<strong>${q?'没有找到会话':'这里还没有会话'}</strong><p>${q?'试试其他关键词':'新建群聊，或与 Agent 单独聊天。'}</p>${!q?btn('新建群聊','new-group'):''}</div>`;
 const archived=[],regular=[];
 for(const chat of matches){
  const group=isArchived(chat.id)?archived:regular;
  group.push(renderChatRow(chat));
 }
 const section=archived.length?`<button type="button" id="archive-toggle" class="archive-folder" data-action="archive-toggle" aria-expanded="${ui.archiveOpen}" aria-controls="archived-chats">
  <span class="archive-glyph">${icon('archive')}</span><strong>已归档</strong><span>${archived.length}</span>${icon('chevron')}
 </button><div class="archive-items" id="archived-chats" role="group" aria-label="已归档会话" ${ui.archiveOpen?'':'inert'}>
  <div class="archive-items-inner">${archived.join('')}</div>
 </div>`:'';
 return section+regular.join('');
}
function setArchiveExpanded(expanded){
 const header=document.querySelector('.archive-folder'),items=document.getElementById('archived-chats');
 if(!header||!items)return;
 ui.archiveOpen=expanded;
 header.setAttribute('aria-expanded',String(expanded));
 items.inert=!expanded;
}
function renderContactsList(){
 const q=ui.chatSearch.trim().toLowerCase(),people=S.users.filter(u=>u.id!==S.user.id&&u.name.toLowerCase().includes(q)),agents=S.agents.filter(a=>(a.name+' '+a.description).toLowerCase().includes(q));
 const rows=people.map(u=>`<button class="contact-row" data-action="dm-person" data-id="${esc(u.id)}" ${ui.openingContact?'disabled':''}>${avatar(u.id)}<span class="grow"><strong>${esc(u.name)}</strong><small>${esc([u.department,u.job_title].filter(Boolean).join(' · ')||'频道成员')} · 点击开始单聊</small></span>${icon('message')}</button>`).join('');
 return `<div class="contact-heading"><span>伙伴</span><span>${people.length}</span></div>${rows||`<div class="contact-empty">${q?'没有匹配的伙伴':'频道里还没有其他伙伴'}${!q&&S.workspace.id!=='ps_'+S.user.id&&['owner','admin'].includes(S.role)?'<button data-action="create-invitation">邀请伙伴加入频道</button>':''}</div>`}<div class="contact-heading"><span>Agent</span><span>${agents.length}</span></div>${agents.map(a=>`<button class="contact-row" data-action="${a.enabled&&(a.owned||a.scope!=='groups')?'dm-agent':'agent-detail'}" data-id="${esc(a.id)}" ${ui.openingContact?'disabled':''}>${avatar(a.id)}<span class="grow"><strong>${esc(a.name)}</strong><small>${esc(!a.enabled?'已停用 · 查看资料':a.scope==='groups'&&!a.owned?'共享到指定群聊 · 查看资料':a.skills[0]||a.description)}</small></span>${icon('right')}</button>`).join('')||'<div class="contact-empty">没有匹配的 Agent</div>'}`;
}
function renderSidebarList(){return ui.sidebarMode==='contacts'?renderContactsList():renderChatsList();}
function renderConversationSidebar(){
 const contacts=ui.sidebarMode==='contacts';
 return `<aside class="conversation-sidebar"><div class="sidebar-header"><div class="sidebar-profile"><span class="sidebar-initial" aria-hidden="true">${esc(Array.from(S.user.name||'?')[0].toUpperCase())}</span><span class="grow"><strong>${esc(S.user.name)}</strong><small>你的全部会话</small></span>${systemArtButton('settings','settings','会话与个人设置')}</div><div class="sidebar-mode" role="group" aria-label="会话与通讯录">${[['chats','聊天'],['contacts','通讯录']].map(([mode,label])=>`<button data-action="sidebar-mode" data-mode="${mode}" class="${ui.sidebarMode===mode?'active':''}" aria-pressed="${ui.sidebarMode===mode}">${label}</button>`).join('')}</div><label class="sidebar-search">${icon('search')}<input id="chat-search" type="search" autocomplete="off" value="${esc(ui.chatSearch)}" placeholder="${contacts?'搜索伙伴或 Agent':'搜索会话'}" aria-label="${contacts?'搜索通讯录':'搜索会话'}"></label></div>${contacts?'':`<div class="sidebar-tabs" role="group" aria-label="会话类型">${[['all','全部'],['group','群聊'],['direct','单聊']].map(([key,label])=>`<button class="${ui.chatFilter===key?'active':''}" data-action="chat-filter" data-filter="${key}" aria-pressed="${ui.chatFilter===key}">${label}${key==='all'?`<span>${S.chats.length}</span>`:''}</button>`).join('')}${iconButton('plus','new-group','新建群聊')}</div>`}<div id="chat-list" class="chat-list">${renderSidebarList()}</div><button class="sidebar-agent-entry" data-action="nav" data-view="agents">${systemArt('assistant')}<span><strong>发现更多 Agent</strong><small>让新的能力加入协作</small></span>${icon('right')}</button><div class="sidebar-foot"><span class="dot ${ui.connection==='connected'?'':'offline'}"></span><span>${S.users.filter(u=>u.kind!=='agent').length} 位成员 · ${S.agents.length} 个 Agent</span>${icon('lock')}</div></aside>`;
}
function renderChat(){
 const base=currentChat(),historyWindow=historyWindows.get(base?.id),c=historyWindow?{...base,messages:historyWindow.messages,historyExhausted:!historyWindow.has_before}:base,sidebar=renderConversationSidebar();
 if(!c){
  const hasArchived=S.chats.some(c=>isArchived(c.id));
  const empty=hasArchived?'<h2>选择一个会话</h2><p>展开「已归档」即可查看会话。</p>':
   `<h2>让协作从这里开始</h2><p>创建一个群聊，邀请伙伴与 Agent 一起工作。</p>${btn(icon('plus')+'新建群聊','new-group','',true)}`;
  return sidebar+`<main class="chat-pane"><div class="chat-welcome">${systemArt('project')}${empty}</div></main>`;
 }
 const peer=c.kind==='direct'?agent(c.agentId):null;
 const groupTasks=chatTasks(c),working=groupTasks.filter(activeTask),workingCount=c.taskCounts?.open_count??working.length,totalTasks=c.taskCounts?.total??groupTasks.length,completedCount=c.taskCounts?.completed??groupTasks.filter(t=>t.status==='completed').length,online=c.members.filter(id=>agent(id)?.status==='online').length;
 return sidebar+`<section class="chat-pane"><header class="chat-header"><button class="icon-button mobile-back" data-action="back-chats" aria-label="返回会话">${icon('left')}</button>${chatAvatar(c)}<div class="grow chat-heading"><h1>${esc(peer?.name||c.name)}</h1><div class="subtitle">${c.kind==='group'?`${c.members.filter(id=>!agent(id)).length} 位成员<span>·</span>${c.members.filter(id=>agent(id)).length} 个 Agent`:peer?esc(peer.role+' · '+peer.connectionLabel):'单独聊天'}${c.kind==='group'&&online?`<span class="header-online"><i></i>${online} 在线</span>`:''}</div></div><div class="chat-header-actions">${iconButton('more','people-chat-options','会话设置')}${iconButton('search','search','搜索聊天')}<button class="icon-button" data-action="members" aria-label="查看群成员">${icon('group')}</button><button class="chat-detail-toggle ${ui.inspector?'active':''}" data-action="toggle-inspector" aria-label="协作详情" aria-expanded="${ui.inspector}">${icon('panel')}<span>协作</span></button></div></header><button class="chat-task-strip" data-action="open-chat-tasks">${icon('tasks')}<span>${workingCount?`<strong>${workingCount}</strong> 个任务正在协作`:totalTasks?`${completedCount} 个任务已完成，${c.kind==='group'?'结果已回到群聊':'结果已返回当前对话'}`:'当前对话的任务与结果'}</span><span class="task-strip-total">${totalTasks?'全部 '+totalTasks:'查看任务'}${icon('right')}</span></button><div class="message-timeline"><div id="messages" class="messages" data-chat-id="${c.id}" data-last-seq="${c.messages.at(-1)?.seq||0}" role="log" aria-label="聊天消息" aria-live="polite" aria-relevant="additions">${c.messages.length?`${(historyWindow?.has_before||c.messages.length>=150)&&!c.historyExhausted?'<button class="load-older text-button" data-action="older-messages">加载更早的消息</button>':''}${timelineEntries(c.messages).map(({message,divider,grouped})=>(divider?`<div class="${divider.kind==='day'?'date':'time'}-divider" role="separator" aria-label="${esc(divider.label)}"><span>${esc(divider.label)}</span></div>`:'')+renderMessage(message,{grouped,chat:c})).join('')}${historyWindow?.has_after?'<button class="load-older text-button" data-action="newer-messages">加载之后的消息</button>':''}`:renderChatWelcome(c)}</div><button class="jump-latest" data-action="latest-messages" hidden>${icon('chevron')}<span>回到最新消息</span></button></div>${renderComposer(c)}</section>`;
}
function renderChatWelcome(c){const available=S.agents.filter(a=>c.members.includes(a.id)&&callableAgent(a,c));return `<div class="chat-welcome">${systemArt(c.kind==='group'?'project':'assistant')}<span class="welcome-kicker">${c.kind==='group'?'人和 Agent，一起工作':'你的专属协作对话'}</span><h2>从一句话，开始协作</h2><p>分享想法、讨论计划，或 @ 一个 Agent 把事情推进。</p><div class="welcome-agents">${available.slice(0,2).map(a=>`<button class="welcome-agent" data-action="prompt" data-id="${a.id}">${avatar(a.id)}<span><strong>${esc(a.name)}</strong><small>${esc(a.skills[0]||a.description)}</small></span>${icon('at')}</button>`).join('')}</div><button class="text-button welcome-invite" data-action="invite">${icon('plus')}邀请伙伴与 Agent</button></div>`;}
function messageQuote(m,c){
 if(m.replyTo)return m.replyTo;const origin=m.artifactTaskId&&task(m.artifactTaskId)?.messageId;if(!origin)return null;const source=c.messages.find(x=>x.id===origin)||chatById(c.id)?.messages.find(x=>x.id===origin);return source?{id:source.id,sender:source.sender,text:source.text}:null;
}
function quoteBlock(quote,cid){return `<button class="message-quote" data-action="quote-source" data-chat="${esc(cid)}" data-id="${esc(quote.id)}" aria-label="查看引用的原消息">${icon('reply')}<span><strong>${esc(person(quote.sender).name)}</strong><small>${esc(quoteExcerpt(quote.text))}</small></span></button>`;}
function messageSources(m){
 return (m.sources||[]).map((r,i)=>r.kind==='web'&&/^https?:\/\//i.test(r.id)?`<a class="office-inline-link" href="${esc(r.id)}" target="_blank" rel="noopener noreferrer">[${i+1}] ${esc(r.label)}</a>`:`<button class="office-inline-link" data-action="secretary-source" data-message="${esc(m.id)}" data-index="${i}">[${i+1}] ${esc(r.label)}</button>`).join('');
}
function renderMessage(m,{grouped=false,chat:c=currentChat()}={}){
 if(m.sender==='system')return `<div class="message-system"><span>${esc(m.text)}</span></div>`;
 const a=person(m.sender),resultTask=m.artifactTaskId&&task(m.artifactTaskId),artifact=resultTask?.artifact,officeResult=resultTask?.output?.sources?renderOfficeTeamLinks(resultTask.output,{esc,icon,id:resultTask.id}):'',collaboration=resultTask?.output?.collaboration?renderCollaborationLinks(resultTask.output,{esc,icon,id:resultTask.id}):'',quote=messageQuote(m,c);
 return `<article id="message-${esc(m.id)}" class="message ${m.sender==='me'?'own':''} ${grouped?'grouped':''}" aria-label="${esc(a.name)} ${esc(m.time)}">${avatar(m.sender)}<div class="message-main"><div class="message-bubble" ${S.personalEnabled?'draggable="true" data-pet-ref="message" data-id="'+esc(m.id)+'"':''}><div class="message-meta">${esc(a.name)}${agent(m.sender)?'<span class="agent-label">Agent</span>':''}</div>${quote?quoteBlock(quote,c.id):''}<div class="message-content">${formatMessageText(m.text,{escape:esc,renderPlain:renderText})}</div>${messageSources(m)}${(m.taskIds||[]).map(id=>task(id)?inlineTask(task(id)):`<button class="office-inline-link" data-action="task" data-id="${id}">查看关联任务 ${icon('right')}</button>`).join('')}${officeResult?officeResult:collaboration?collaboration:artifact?fileItem(artifact,m.artifactTaskId):m.artifactTaskId?`<button class="office-inline-link" data-action="task" data-id="${m.artifactTaskId}">查看任务成果 ${icon('right')}</button>`:''}${m.fileIds?.length?`<div class="message-files">${m.fileIds.map(fid=>{const name=officeUI.fileName(fid)||m.files?.find(f=>f.id===fid)?.name||'查看附件';return `<button class="chat-file-link" draggable="true" data-pet-ref="file" data-action="office-file" data-id="${esc(fid)}" title="${esc(name)}">${attachments.badge({name})}<span>${esc(name)}</span>${icon('right')}</button>`;}).join('')}</div>`:''}<div class="message-footer">${S.personalEnabled?`<button class="message-reply" data-action="give-to-pet" data-id="${esc(m.id)}" title="交给小智" aria-label="交给小智">${icon('spark')}</button>`:''}<button class="message-bookmark ${S.bookmarks?.includes(m.id)?'saved':''}" data-action="people-bookmark" data-id="${esc(m.id)}" aria-label="${S.bookmarks?.includes(m.id)?'取消收藏消息':'收藏消息'}" aria-pressed="${S.bookmarks?.includes(m.id)||false}" title="收藏消息">${icon('star')}</button><button class="message-reply" data-action="reply-message" data-id="${esc(m.id)}" aria-label="引用回复 ${esc(a.name)}" title="引用回复">${icon('reply')}</button><div class="message-time"><time>${esc(m.time)}</time>${m.sender==='me'?`<span title="已发送">${icon('check')}</span>`:''}</div></div></div></div></article>`;
}
function fileItem(file,id){return `<button class="file-item" data-action="artifact" data-id="${id}"><span class="file-icon">${icon('file')}</span><span class="grow"><strong>${esc(file.name)}</strong><small>任务成果 · 点击查看</small></span>${icon('right')}</button>`;}
function inlineTask(t){
 const percent=taskProgress(t),bucket=taskBucket(t),unknown=t.effectStatus==='unknown'||t.waiting?.effect_unknown,tone=bucket==='waiting'?'waiting':bucket==='completed'?'completed':t.status==='failed'?'failed':bucket==='active'?'active':'neutral',running=t.status==='running'&&!unknown;
 const label=unknown?(t.status==='canceled'?'已取消 · 待核对':'结果待核对'):statusNames[t.status]||t.status,name=t.title||t.capability.name,hint=taskAction(t,{userId:S.user.id,role:S.role}).hint,description=person(t.agents[0]).name+(hint&&hint!==statusNames[t.status]?' · '+hint:''),symbol=unknown?'info':running?'loader':t.status==='completed'?'check':t.status==='failed'?'info':t.status==='canceled'?'x':t.status==='paused'?'pause':'clock';
 return `<div class="inline-task" data-status="${t.status}" data-tone="${tone}"><button class="compact-task-button" data-action="task" data-id="${t.id}" aria-label="查看任务 ${esc(name)} · ${esc(label)}${running&&percent!==null?' · '+percent+'%':''}" title="${esc(description)}">${icon(symbol,running?'spinner':'')}<span class="grow"><strong class="inline-task-title">${esc(name)}</strong><small>${esc(description)}</small></span><span class="inline-task-status">${esc(label)}${running&&percent!==null?`<span class="inline-task-percent">${percent}%</span>`:''}</span>${icon('right')}</button>${running?progressBar(t):''}</div>`;
}
const personalAlias={id:'personal-alias',name:'我的小智',skills:['私人助理 · 草稿仅自己可见'],description:'私下准备群周报',status:'online'};
function groupHasCompanion(){return S.personalEnabled&&currentChat()?.kind==='group';}
function mentionCatalog(){return groupHasCompanion()?[personalAlias,...S.agents.filter(a=>a.name!==personalAlias.name)]:S.agents;}
function mentionOptions(){const q=ui.mentionQuery.toLowerCase();return [...mentionCatalog().filter(a=>(a===personalAlias||callableAgent(a))&&(!q||(a.name+' '+a.skills.join(' ')+' '+a.description).toLowerCase().includes(q))).sort((a,b)=>Number(currentChat()?.members.includes(b.id))-Number(currentChat()?.members.includes(a.id))||Number(b.status==='online')-Number(a.status==='online')),...S.users.filter(u=>u.id!==S.user.id&&currentChat()?.members.includes(u.id)&&(!q||u.name.toLowerCase().includes(q))).map(u=>({...u,human:true,skills:['群聊成员'],description:'通知此成员',status:'online'}))];}
function mentionPopup(){
 if(!ui.mentionOpen)return '';const options=mentionOptions(),c=currentChat();
 return `<div class="mention-popup"><div class="mention-heading"><span>${icon('at')}选择成员或 Agent</span><kbd>esc 关闭</kbd></div><div id="agent-mention-list" class="mention-options" role="listbox" aria-label="选择成员或 Agent">${options.map((a,i)=>{const member=c?.members.includes(a.id),previous=options[i-1];return `${!i||a===personalAlias||previous===personalAlias||member!==c?.members.includes(previous?.id)?`<div class="mention-section">${a===personalAlias?'私人助理':a.human?'群聊成员':member?'本群 Agent':'其他可用 Agent · 选择后加入本群'}</div>`:''}<button id="mention-option-${i}" role="option" aria-selected="${i===ui.mentionIndex}" class="mention-option ${i===ui.mentionIndex?'active':''}" data-action="mention" data-id="${a.id}">${avatar(a.id,'sm')}<span class="grow"><strong>${esc(a.name)}</strong><small>${esc(a.skills.join(' · ')||a.description)}</small></span><span class="mention-state ${a.status==='online'?'online':''}">${a.human?'通知成员':a.status==='online'?'可调用':'待连接'}</span>${i===ui.mentionIndex?icon('arrow'):''}</button>`;}).join('')||`<div class="mention-empty">没有匹配的 Agent<br><span>可以换个名称或能力关键词。</span></div>`}</div><div class="mention-footer"><span>↑ ↓ 选择</span><span>↵ 确认 · 可连续 @ 多个 Agent</span></div></div>`;
}
function draftRecipients(){const value=ui.drafts[ui.chatId]||'',seen=new Set();return findAgentMentions(value,mentionCatalog()).map(m=>m.agent).filter(a=>!seen.has(a.id)&&seen.add(a.id));}
function renderDraftTargets(){const selected=draftRecipients();return selected.length?`<span class="target-label">本次调用</span>${selected.map(a=>`<span class="draft-target">${avatar(a.id,'sm')}<span>${esc(a.name)}</span><button data-action="remove-mention" data-id="${a.id}" aria-label="移除 ${esc(a.name)}">${icon('x')}</button></span>`).join('')}<span class="target-note">${selected.includes(personalAlias)?'小智会私下回复':selected.length>1?'分别执行，结果返回当前对话':''}</span>`:'';}
function renderComposerReply(c){const quote=ui.replyTargets[c.id];return quote?`<div class="composer-reply">${icon('reply')}<span class="grow"><strong>回复 ${esc(quote.name||person(quote.sender).name)}</strong><small>${esc(quoteExcerpt(quote.text))}</small></span><button data-action="cancel-reply" aria-label="取消引用回复">${icon('x')}</button></div>`:'';}
function renderComposer(c){const available=S.agents.filter(a=>c.members.includes(a.id)&&callableAgent(a,c));return `<div class="composer-area"><div class="quick-prompts"><span class="quick-label">快捷调用</span>${available.slice(0,2).map(a=>`<button class="quick-prompt" data-action="prompt" data-id="${a.id}">${icon('at')}${esc(a.skills[0]||a.name)}</button>`).join('')}${available.length>1?`<button class="quick-prompt" data-action="multi-prompt">${icon('group')}多 Agent 协作</button>`:''}</div><div class="composer-box"><div class="chat-drop-hint" aria-hidden="true">${icon('clip')}松开以添加附件</div>${attachments.tray(c.id)}${renderComposerReply(c)}${mentionPopup()}<div id="draft-targets" class="draft-targets">${renderDraftTargets()}</div><textarea id="composer" rows="1" ${ui.sending?'readonly':''} placeholder="${attachments.list(c.id).length?'添加说明，或直接发送':'发送消息，@ 调用 Agent'}"  aria-label="消息输入框" aria-haspopup="listbox" ${ui.mentionOpen?'aria-controls="agent-mention-list"':''}>${esc(ui.drafts[c.id]||'')}</textarea><div class="composer-tools"><button class="composer-agent-button" data-action="open-mentions" aria-label="选择成员或 Agent">${icon('at')}<span>Agent</span></button><div class="attachment-tool"><button type="button" class="attachment-pick" data-action="pick-chat-files" title="添加本机文件" aria-label="添加本机文件" ${ui.sending?'disabled':''}>${icon('clip')}<span>附件</span></button><button type="button" class="attachment-library" data-action="office-attach-file" title="从会话文件中选择" aria-label="从会话文件中选择" ${ui.sending?'disabled':''}>${icon('chevron')}</button></div>${iconButton('mic','voice-input','语音输入')}${iconButton('plus','invite','邀请成员')}<span class="composer-hint">Enter 发送 · Shift + Enter 换行</span><button class="send-button" data-action="send" aria-label="发送消息" ${ui.sending||(!(ui.drafts[c.id]||'').trim()&&!attachments.list(c.id).length)?'disabled':''}>${icon(ui.sending?'loader':'arrow',ui.sending?'spinner':'')}</button></div></div><span class="composer-caption">${c.kind==='direct'&&c.agentId?'发送后由当前 Agent 处理':'沟通与执行，在同一个对话里'}</span></div>`;}
function syncChatDraftPreview(){const row=[...document.querySelectorAll('.chat-row')].find(el=>el.dataset.id===ui.chatId),preview=row?.querySelector('.chat-preview'),c=currentChat();if(!preview||!c)return;const draft=ui.drafts[c.id]?.trim(),last=c.messages.at(-1);preview.innerHTML=draft?'<span class="draft-label">草稿</span> '+esc(draft):last?esc((last.sender==='system'?'':person(last.sender).name+'：')+(last.text||((last.fileIds||[]).length?'[附件] '+(last.files?.[0]?.name||'文件'):''))):'发一条消息，开始共同协作';}
function syncComposer(){syncChatDraftPreview();const el=document.getElementById('composer');if(!el)return;el.style.height='auto';el.style.height=Math.min(120,Math.max(38,el.scrollHeight))+'px';el.setAttribute('aria-expanded',String(ui.mentionOpen));if(ui.mentionOpen&&mentionOptions().length){el.setAttribute('aria-controls','agent-mention-list');el.setAttribute('aria-activedescendant','mention-option-'+ui.mentionIndex);}else{el.removeAttribute('aria-controls');el.removeAttribute('aria-activedescendant');}const targets=document.getElementById('draft-targets');if(targets)targets.innerHTML=renderDraftTargets();}
function updateMentionPopup(){const old=document.querySelector('.mention-options'),top=old?.scrollTop||0;document.querySelector('.mention-popup')?.remove();if(ui.mentionOpen)document.querySelector('.composer-box')?.insertAdjacentHTML('afterbegin',mentionPopup());const list=document.querySelector('.mention-options');if(list){list.scrollTop=top;const active=list.querySelector('.active');if(active){if(active.offsetTop<list.scrollTop)list.scrollTop=active.offsetTop;else if(active.offsetTop+active.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=active.offsetTop+active.offsetHeight-list.clientHeight;}}syncComposer();}
function syncLatestButton(){const button=document.querySelector('.jump-latest');if(!button)return;button.hidden=!ui.messageAway&&!historyWindows.has(ui.chatId);button.querySelector('span').textContent=historyWindows.has(ui.chatId)?'返回最新消息':ui.newMessages?`${ui.newMessages} 条新消息`:'回到最新消息';}
function taskControlFooter(t){return t?taskUI.footer(t):'';}
function renderInspector(){
 const c=currentChat(),members=ui.inspectorTab==='members',all=chatTasks(c).slice().reverse(),list=all.filter(t=>ui.inspectorTaskFilter!=='active'||activeTask(t)),selected=task(ui.taskId),t=selected&&selected.chatId===c?.id?selected:null;
 return `<aside class="inspector" aria-label="协作详情" ${innerWidth<=1050?'role="dialog" aria-modal="true"':''}><header class="inspector-header"><span>${systemArt('task')}协作详情</span>${iconButton('x','close-inspector','关闭详情')}</header><div class="inspector-tabs"><button class="${!members?'active':''}" data-action="inspector-tab" data-tab="task" aria-pressed="${!members}">任务 <span>${all.length}</span></button><button class="${members?'active':''}" data-action="inspector-tab" data-tab="members" aria-pressed="${members}">成员 <span>${c?.members.length||0}</span></button></div><div class="inspector-body">${members&&c?`<div class="inspector-section-title">会话成员<button class="text-button" data-action="invite">${icon('plus')}邀请</button></div>${c.members.map(id=>`<div class="member-row">${avatar(id)}<span class="grow"><strong>${esc(person(id).displayName||person(id).name)}${id==='me'?'<span class="member-me">我</span>':''}</strong><small>${agent(id)?esc(agent(id).skills.join(' · ')):'频道成员'}</small></span>${agent(id)?`<button class="mention-state ${agent(id).status==='online'?'online':''}" data-action="agent-detail" data-id="${id}">${agent(id).status==='online'?'在线':'待连接'}</button>`:''}</div>`).join('')}`:`${all.length?`<div class="inspector-list-heading"><span>会话任务</span><div role="group" aria-label="详情任务筛选">${[['all','全部'],['active','进行中']].map(([key,label])=>`<button data-action="inspector-task-filter" data-filter="${key}" class="${ui.inspectorTaskFilter===key?'active':''}" aria-pressed="${ui.inspectorTaskFilter===key}">${label}</button>`).join('')}</div></div><div class="inspector-task-list">${list.map(item=>`<button class="inspector-task ${t?.id===item.id?'selected':''}" data-action="task" data-id="${item.id}">${avatar(item.agents[0],'sm')}<span class="grow"><strong>${esc(item.capability.name||item.title)}</strong><small>${esc(person(item.agents[0]).name)}</small></span><span class="task-status-dot ${item.status}" title="${esc(statusNames[item.status])}"></span><span class="visually-hidden">${esc(statusNames[item.status])}</span></button>`).join('')||'<p class="inspector-list-empty">当前没有进行中的任务</p>'}</div>`:''}${t?renderTaskDetail(t):`<div class="inspector-empty">${systemArt('task')}<h3>${all.length?'选择一个任务':'让想法，开始执行'}</h3><p>${all.length?'查看进度、处理过程和任务结果。':'调用 Agent 后，进度与结果会出现在这里。'}</p><button class="btn soft" data-action="open-mentions">${icon('at')}调用 Agent</button></div>${c?`<div class="inspector-available"><div class="inspector-section-title">已就位的 Agent <span>${c.members.filter(id=>callableAgent(agent(id),c)).length}</span></div>${c.members.filter(id=>callableAgent(agent(id),c)).map(id=>`<button class="available-agent" data-action="prompt" data-id="${id}">${avatar(id,'sm')}<span class="grow"><strong>${esc(person(id).name)}</strong><small>${esc(agent(id).skills[0])}</small></span>${icon('at')}</button>`).join('')}</div>`:''}`}`}</div>${!members?taskControlFooter(t):''}</aside>`;
}
function renderTaskDetail(t){return taskUI.detail(t);}
function filteredAgents(){return S.agents.filter(a=>(ui.agentTab!=='mine'||a.installed||a.scope==='members')&&(ui.agentTab!=='team'||a.scope==='team')&&(ui.agentTab!=='manage'||a.owned)&&(ui.agentFilter==='all'||a.category===ui.agentFilter)&&(!ui.agentSearch||(a.name+a.description+a.skills.join('')).toLowerCase().includes(ui.agentSearch.toLowerCase())));}
function renderAgents(){const list=filteredAgents();return `<main class="content-view"><header class="page-heading"><div><h1>Agent</h1><p>让能力接入网络，与伙伴一起工作。</p></div>${S.serviceApiEnabled?'<div class="svc-entry">'+btn('接入已有服务','service-open')+btn(icon('plus')+'创建 Agent','connect-agent','',true)+'</div>':btn(icon('plus')+'创建 Agent','connect-agent','',true)}</header><div class="page-tabs">${[['mine','我的 Agent'],['team','频道目录'],['manage','接入与共享']].map(([id,label])=>`<button class="${ui.agentTab===id?'active':''}" data-action="agent-tab" data-tab="${id}">${label}</button>`).join('')}</div>${ui.agentTab==='manage'?`<div class="agent-onboarding-banner">${systemArt('network')}<div class="grow"><strong>让你的 Agent 加入工作网络</strong><p>接入模型或自定义能力，选择可以使用它的伙伴。</p></div>${btn('接入指南','help')}</div>`:''}<div class="toolbar"><label class="search-field">${icon('search')}<input id="agent-search" type="search" autocomplete="off" value="${esc(ui.agentSearch)}" placeholder="搜索 Agent 或能力" aria-label="搜索 Agent"></label><div class="filter-pills">${categories.map(([id,label])=>`<button data-action="agent-filter" data-filter="${id}" class="${ui.agentFilter===id?'active':''}">${label}</button>`).join('')}</div></div><div class="section-caption">${list.length} 个 Agent · ${({mine:'已添加或共享给我',team:'当前频道可用',manage:'由我维护'})[ui.agentTab]}</div>${ui.agentTab==='manage'?setupUI.renderManagement(list):`<div class="agent-grid">${list.map(a=>`<article class="agent-card"><div class="agent-card-top">${avatar(a.id)}<button class="agent-card-title" data-action="agent-detail" data-id="${a.id}"><h3>${esc(a.name)}</h3><span class="provider">${esc(a.provider)} · ${esc(a.role)}</span></button><button class="icon-button more" data-action="agent-detail" data-id="${a.id}" aria-label="查看${esc(a.name)}详情">${icon('more')}</button></div><p>${esc(a.description)}</p><div class="tags">${a.sharedTemplate?'<span class="tag">已共享模板</span>':''}${a.skills.map(s=>`<span class="tag">${esc(s)}</span>`).join('')}</div><div class="agent-card-foot"><span class="label"><span class="dot ${a.status==='online'?'':'offline'}"></span>${esc(a.connectionLabel)} · ${audienceLabel(a.scope)}</span><div class="row" style="gap:3px">${a.owned?iconButton('share','share-agent','共享 '+a.name,`data-id="${a.id}"`):''}${btn('加入群聊','join-agent',`data-id="${a.id}"`)}</div></div></article>`).join('')}</div>${list.length?'':`<div class="empty">${icon('agents')}<p>还没有相关 Agent。<br>可创建新 Agent 或接入已有能力。</p>${btn('创建 Agent','connect-agent','',true)}</div>`}`}</main>`;}
function renderTasks(){return ui.taskSection==='work'?officeUI.renderView('work'):taskUI.renderCenter().replace('<div class="tc-summary"',officeUI.taskTabs()+'<div class="tc-summary"');}
function renderResources(){return officeUI.renderView('resources');}
function openModal(type,data={}){ui.mentionOpen=false;ui.modal={type,...data};ui.focusModal=true;render();}
function shell(title,body,footer='',wide=false,extraClass='',headerActions=''){return `<div class="modal-overlay" data-action="overlay"><section class="modal ${wide?'wide':''} ${extraClass}" data-modal-key="${ui.modal?.type||''}-${ui.modal?.step??''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><h2 id="modal-title">${esc(title)}</h2>${headerActions}${iconButton('x','close-modal','关闭对话框','id="modal-close"')}</header><div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}</section></div>`;}
function channelHeading(w){
 const name='<span class="channel-name-text">'+esc(w.name)+'</span>';
 return w.channel_tag?name+'<span class="channel-number">'+esc(w.channel_tag)+'</span>':name;
}
function renderNetworkMenu(m){
 const anchor=document.querySelector('.workspace-switch')?.getBoundingClientRect();
 const width=Math.min(350,innerWidth-24),left=Math.max(12,Math.min(anchor?.left||12,innerWidth-width-12)),top=(anchor?.bottom||47)+8;
 const personalId='ps_'+S.user.id;
 const query=(m.query||'').trim().toLocaleLowerCase(),items=(m.workspaces||[]).filter(w=>channelLabel(w).toLocaleLowerCase().includes(query)).sort((a,b)=>Number(b.id===personalId)-Number(a.id===personalId));
 return `<div class="modal-overlay channel-overlay" data-action="overlay"><section class="modal channel-menu" role="dialog" aria-modal="true" aria-labelledby="channel-title" style="left:${left}px;top:${top}px;width:${width}px;max-height:calc(100dvh - ${top+12}px)">
  <header class="channel-menu-heading"><div><h2 id="channel-title">切换频道</h2><p>一个频道，一个独立网络</p></div>${iconButton('x','close-modal','关闭频道列表')}</header>
  <label class="channel-search">${icon('search')}<input id="channel-search" aria-label="搜索频道" placeholder="搜索频道名或 #编号" value="${esc(m.query||'')}" autofocus></label>
  <div class="channel-list" aria-label="我的频道">${m.busy?`<div class="channel-empty">${icon('loader','spinner')}正在获取频道…</div>`:items.map(w=>`<button class="channel-item ${w.id===S.workspace.id?'selected':''}" id="channel-${w.id}" data-action="switch-workspace" data-id="${w.id}" aria-current="${w.id===S.workspace.id?'true':'false'}"><span class="channel-avatar">${w.id===personalId?avatar(personalAlias.id):systemArt('network')}</span><span class="channel-copy"><strong class="channel-heading">${channelHeading(w)}</strong><small>${w.id===personalId?'仅自己可见':w.member_count+' 位成员 · '+w.agent_count+' 个 Agent'}</small></span>${w.id===S.workspace.id?icon('check','channel-current'):icon('globe','channel-network')}</button>`).join('')||'<div class="channel-empty">没有找到相关频道</div>'}</div>
  ${m.error?`<p class="form-error">${esc(m.error)}</p>`:''}
  <footer class="channel-menu-actions"><button data-action="open-create-network">${icon('plus')}<span>创建频道</span></button><button data-action="open-join-network">${icon('link')}<span>加入频道</span></button>${S.workspace.id!==personalId&&['owner','admin'].includes(S.role)?`<button data-action="create-invitation">${icon('group')}<span>邀请成员进入当前频道</span></button>`:''}</footer>
 </section></div>`;
}
function renderModal(){const m=ui.modal;if(!m)return '';const error=m.error?`<p class="form-error" role="alert">${esc(m.error)}</p>`:'';
 const voiceModal=voiceUI.modal(m);if(voiceModal!==null)return voiceModal;
 const peopleModal=peopleUI.modal(m);if(peopleModal!==null)return peopleModal;
 const officeModal=officeUI.modal(m);if(officeModal!==null)return officeModal;
 if(m.type==='workspace')return renderNetworkMenu(m);
 if(m.type==='create-network')return shell('创建频道',`<p>频道可以同名。请在名称后加上 # 和六位数字，作为频道的固定编号。</p><div class="form-field"><label for="network-name">频道名称与编号</label><input id="network-name" data-modal-field="name" value="${esc(m.name||'')}" maxlength="67" placeholder="例如：研发组#035218" autofocus></div><div class="network-note">${icon('globe')}<span>每个频道拥有自己的成员和协作资源。创建后可邀请同事加入。</span></div>${error}`,btn('取消','close-modal')+btn(m.busy?'正在创建…':'创建并进入','create-network',m.busy?'disabled':'',true));
 if(m.type==='join-network')return shell('加入频道',`<p>粘贴管理员发来的完整邀请，格式为「#六位编号 空格 邀请码」。使用旧邀请码时，请在前面补上频道编号和空格。</p><div class="form-field"><label for="join-code">频道编号与邀请码</label><input id="join-code" data-modal-field="joinCode" value="${esc(m.joinCode||'')}" placeholder="#035218 zw_invite_…" spellcheck="false" autocapitalize="none" autofocus></div>${error}`,btn('取消','close-modal')+btn(m.busy?'正在加入…':'加入频道','join-workspace',m.busy?'disabled':'',true));
 if(m.type==='invitation')return shell('邀请同事加入频道',`<p>将下方完整邀请发给同事。同事在“加入频道”中粘贴后，即可加入「${esc(channelLabel(S.workspace))}」。</p><div class="code-preview" style="user-select:all">${esc(m.code)}</div><p class="small muted">有效期至 ${new Date(m.expires).toLocaleString('zh-CN')}；最多使用 10 次。邀请码只授予当前频道的网络成员身份，不修改私有 Site 的访问范围。</p>`,btn('复制完整邀请','copy-invitation')+btn('完成','close-modal','',true));
 if(m.type==='help')return shell('接入指南','<ol class="document-view"><li>创建 Agent 时，告诉小智你的用途，或从能力卡片库选择。</li><li>确认身份卡，再测试并发布。已有服务可直接粘贴接口地址接入。</li><li>邀请分身加入群聊，通过 @ 协作。已发布分身可在高级连接器中连接设备或自定义模型。</li></ol>',btn('创建 Agent','connect-agent','',true));
 if(m.type==='notifications'){const list=S.tasks.filter(t=>taskBucket(t)==='waiting');return shell('等待处理的任务',list.length?list.map(t=>`<button class="group-pick" data-action="task" data-id="${t.id}">${avatar(t.agents[0],'sm')}<span class="grow"><strong>${esc(t.title||t.capability.name)}</strong><small>${esc(taskAction(t,{userId:S.user.id,role:S.role}).hint)}</small></span>${icon('right')}</button>`).join(''):'<div class="empty">没有等待处理的任务</div>',btn('任务中心','nav','data-view="tasks"')+btn('关闭','close-modal'));}
 if(m.type==='new-group')return shell('新建群聊',`<p>邀请本频道的成员和可见 Agent 一起工作。</p><div class="form-field"><label for="group-name">群聊名称</label><input id="group-name" data-modal-field="name" value="${esc(m.name||'')}" placeholder="例如：项目协作组" maxlength="60" autofocus></div><div class="result-heading">选择成员</div><div class="people-picks">${[...Object.keys(humans).filter(id=>id!=='me'&&!agent(id)).map(id=>({id,name:person(id).name})),...S.agents.filter(a=>a.owned||a.scope!=='groups')].map(a=>`<label class="person-pick">${avatar(a.id,'sm')}<span>${esc(a.name)}</span><input type="checkbox" data-group-member="${a.id}" ${(m.members||[]).includes(a.id)?'checked':''}></label>`).join('')}</div>${error}`,btn('取消','close-modal')+btn(m.busy?'正在创建…':'创建群聊','create-group',m.busy||!m.name?.trim()?'disabled':'',true));
 if(m.type==='invite'){const c=currentChat(),list=[...Object.keys(humans).filter(id=>id!=='me'&&!agent(id)).map(id=>({id,name:person(id).name,skills:['频道成员']})),...S.agents].filter(a=>!c.members.includes(a.id)&&(!agent(a.id)||callableAgent(a,c)));return shell('邀请成员与 Agent',`<p>加入「${esc(c.name)}」，共享本群的沟通与任务。</p>${list.map(a=>`<button class="group-pick" data-action="invite-one" data-id="${a.id}">${avatar(a.id,'sm')}<span class="grow"><strong>${esc(a.name)}</strong><small>${esc(a.skills.join(' · '))}</small></span>${icon('plus')}</button>`).join('')||'<div class="empty">本频道的可见成员已全部加入</div>'}${error}`,btn('创建新 Agent','connect-agent')+(['owner','admin'].includes(S.role)?btn('邀请同事进入空间','create-invitation'):''));}
 if(m.type==='join'){const a=agent(m.agentId);return shell('加入群聊',`<p>选择一个群，邀请 ${esc(a.name)} 参与工作。</p>${S.chats.filter(c=>c.kind==='group'&&(a.owned||a.scope!=='groups'||a.groups.includes(c.id))).map(c=>`<button class="group-pick" data-action="join-to-group" data-id="${c.id}" data-agent="${a.id}">${chatAvatar(c)}<span class="grow"><strong>${esc(c.name)}</strong><small>${c.members.includes(a.id)?'已加入，点击前往':'加入并开始协作'}</small></span>${icon('right')}</button>`).join('')}${error}`,btn('新建群聊','new-group',`data-agent="${a.id}"`));}
 if(m.type==='agent'){const a=agent(m.agentId);return shell('Agent 详情',`<div class="agent-detail-hero">${avatar(a.id,'lg')}<div class="grow"><h3>${esc(a.name)}</h3><small>${esc(a.provider)} · ${esc(a.protocol)}${a.modelName?' · '+esc(a.modelName):''}</small></div><span class="badge ${a.status==='online'?'green':''}">${esc(a.connectionLabel)}</span></div><p class="detail-description">${esc(a.description)}</p><ul class="capability-list">${a.capabilities.map(cap=>`<li>${icon('check')}<span>${esc(cap.name)}<small class="muted" style="display:block;margin-top:5px">${cap.effect==='external_write'?'执行外部操作':cap.effect==='artifact_write'?'协作产出文件':'读取与计算'}</small></span></li>`).join('')}</ul><div class="resource-detail-grid"><div class="detail-field"><small>版本</small><strong>v${esc(a.version)}</strong></div><div class="detail-field"><small>共享范围</small><strong>${audienceLabel(a.scope)}</strong></div></div><div class="divider"></div><div class="row between"><button class="text-button" data-action="manifest" data-id="${a.id}">查看能力清单</button>${a.owned?`<button class="text-button" data-action="share-agent" data-id="${a.id}">共享设置</button>`:`<button class="text-button" data-action="install-agent" data-id="${a.id}">${a.installed?'已添加':'添加到我的 Agent'}</button>`}</div>${a.owned?`<div class="row" style="margin-top:18px;flex-wrap:wrap">${btn(a.enabled?'停用':'启用','toggle-agent',`data-id="${a.id}"`)}${a.runtime==='pull'?btn('重新生成凭证','rotate-token',`data-id="${a.id}"`):''}${(a.runtime==='studio'?btn('编辑 Agent','studio-edit',`data-id="${a.id}"`):'')+btn(a.runtime==='service_api'?'服务连接':a.runtime==='studio'?'高级连接器':a.runtime==='managed_llm'?'配置模型与提示词':'配置能力','publish-version',`data-id="${a.id}"`)+btn('接入诊断','office-diagnostic',`data-id="${a.id}"`)}</div>`:''}`,btn('单独聊天','dm-agent',`data-id="${a.id}" ${!a.owned&&a.scope==='groups'?'disabled title="此 Agent 仅在指定群聊中调用"':''}`)+btn('加入群聊','join-agent',`data-id="${a.id}"`,true));}
 if(m.type==='share')return setupUI.renderShare(m);
 if(m.type==='service-api')return serviceUI.paint(m);
 if(m.type==='studio')return studio.paint(m);
 if(m.type==='studio-connection')return studio.connectionView(m);
 if(m.type==='wizard')return m.mode==='llm'?llmUI.paint(m,setupUI.entryModes(m)):setupUI.renderWizard(m);
 if(m.type==='llm-examples')return shell('快捷调用',m.examples.map((v,i)=>`<button class="group-pick" data-action="choose-model-example" data-index="${i}">${esc(v)}</button>`).join(''),btn('自己输入','choose-model-example'));
 if(m.type==='llm-loading')return shell('配置模型与提示词',esc(m.error||'读取模型配置中…'));
 if(m.type==='llm-success')return shell('Agent 已注册',`<div class="llm-review"><strong>${esc(agent(m.agentId)?.name)}</strong><span class="setup-valid"><i class="dot"></i> 托管在线</span></div>`,btn('打开单聊试一试','dm-agent',`data-id="${m.agentId}"`)+btn('立即加入群聊使用','join-agent',`data-id="${m.agentId}"`,true));
 if(m.type==='token')return setupUI.renderToken(m);
 if(m.type==='manifest')return shell(m.publish?'发布新版本':'能力清单',`${m.publish?'<p>版本不可覆盖。修改版本号后发布，新任务使用新版本，已创建任务保留原契约。</p>':'<p>能力清单不包含连接凭证。</p>'}${m.publish?`<div class="form-field"><textarea id="version-json" data-modal-field="json" style="height:340px;font-family:ui-monospace,monospace;font-size:11px">${esc(m.json)}</textarea></div>`:`<pre class="code-preview" style="max-height:410px">${esc(m.json)}</pre>`}${error}`,btn('导出 JSON','download-manifest',`data-id="${m.agentId}"`)+(m.publish?btn('发布','save-version','',true):btn('关闭','close-modal')),true,'',!m.publish?btn('← 返回详情','agent-detail',`data-id="${esc(m.agentId)}"`):'');
 if(m.type==='rotate')return shell('重新生成 Agent 凭证',`<p>旧凭证将立即失效，现有 Agent 进程需要替换配置。正在执行的任务可能因连接中断而等待恢复或结果核对。</p>${error}`,btn('取消','close-modal')+btn('生成新凭证','confirm-rotate',`data-id="${m.agentId}"`,true));
 if(m.type==='parameters')return shell('确认能力参数',`<p>参数由 Agent 声明的 Schema 生成，提交后还会在服务端校验。</p>${m.calls.map((call,i)=>{const a=agent(call.agent_id),cap=a.capabilities.find(c=>c.id===call.capability_id);return `<div class="divider"></div><div class="row">${avatar(a.id,'sm')}<strong class="small">${esc(a.name)}</strong></div>${a.capabilities.length>1?`<div class="form-field"><label>选择能力</label><select data-call-capability="${i}">${a.capabilities.map(c=>`<option value="${c.id}" ${c.id===cap.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>`:''}${formFields(cap.input_schema,call.input,i,'call')}`;}).join('')}${error}`,btn('取消','close-modal')+btn('发送并创建任务','send-parameters','',true),true);
 if(m.type==='task-input'){
  const t=task(m.taskId);if(!t)return '';
  const approval=m.approval,schema=t.waiting?.schema||{type:'object'};
  const props={...schema.properties};if(approval)for(const key of ['approved','decision','comment'])delete props[key];
  const fields=approval&&!Object.keys(props).length?'':formFields({...schema,properties:props},m.input,0,'signal');
  const note=approval?`<label class="form-field" for="approval-comment">审批备注（可选）<textarea id="approval-comment" data-modal-field="comment" maxlength="1000" placeholder="退回时可以写下原因或修改建议">${esc(m.comment||'')}</textarea></label>`:'';
  const disabled=m.busy?'disabled':'';
  return shell(approval?'处理任务审批':t.status==='waiting_external'?'补充执行结果':'补充任务信息',`<div class="tc-signal-context"><strong>${esc(t.title)}</strong><small>${esc(chatById(t.chatId)?.name)}</small></div><p>${esc(t.waiting?.message||t.waiting?.reason||'请核对本次请求。')}</p>${fields}${note}${error}`,approval?btn('拒绝 / 退回修改','submit-signal','data-decision="rejected" '+disabled)+btn('批准执行','submit-signal','data-decision="approved" '+disabled,true):btn('取消','close-modal')+btn('提交并继续','submit-signal',disabled,true));
 }
 if(m.type==='artifact'){const t=task(m.taskId);return shell('任务结果',`<div class="document-view"><h3>${esc(t.title)}</h3><p class="doc-meta">${esc(person(t.agents[0]).name)} · v${esc(t.agentVersion)} · 已完成</p><pre class="result-content">${esc(t.artifact.content)}</pre></div>`,btn('回到任务','task',`data-id="${t.id}"`)+btn(icon('download')+'下载结果','download-artifact',`data-id="${t.id}"`,true),true);}
 if(m.type==='search')return shell('搜索当前频道',`<label class="search-field" style="width:100%">${icon('search')}<input id="global-search-input" value="${esc(m.query||'')}" placeholder="搜索消息、Agent、任务、文件或资源" aria-label="全局搜索" autofocus></label><div class="search-results">${searchResults(m.query||'')}</div>`);
 return '';
}
function formFields(schema,value,index,kind){for(const [key,prop]of Object.entries(schema.properties||{}))if(value[key]===undefined){if(prop.default!==undefined)value[key]=structuredClone(prop.default);else if(prop.type==='boolean')value[key]=false;}const props=schema.properties||{};if(!Object.keys(props).length)return `<div class="form-field"><label>JSON 参数</label><textarea id="json-${kind}-${index}" aria-label="JSON 参数" data-json-input="${kind}" data-index="${index}" class="json-editor">${esc(ui.modal?.jsonDrafts?.[`json-${kind}-${index}`]??JSON.stringify(value||{},null,2))}</textarea></div>`;return Object.entries(props).map(([key,prop])=>{const current=value?.[key]??prop.default??'',type=prop.type||'string',attrs=`id="parameter-${kind}-${index}-${esc(key)}" data-parameter-kind="${kind}" data-parameter-index="${index}" data-parameter-name="${esc(key)}" data-parameter-type="${type}" aria-label="${esc(prop.title||key)}"`,label=esc(prop.title||key)+(schema.required?.includes(key)?' *':'');let input;if(type==='boolean')input=`<label class="check-row"><input type="checkbox" ${attrs} ${current===true?'checked':''}>${label}</label>`;else if(prop.enum)input=`<label>${label}</label><select ${attrs}><option value="">请选择</option>${prop.enum.map(x=>`<option value="${esc(x)}" ${String(current)===String(x)?'selected':''}>${esc(x)}</option>`).join('')}</select>`;else if(['object','array'].includes(type))input=`<label>${label}</label><textarea class="json-editor" ${attrs}>${esc(typeof current==='object'?JSON.stringify(current,null,2):current)}</textarea>`;else if(key==='text'||prop.maxLength>200)input=`<label>${label}</label><textarea ${attrs}>${esc(current)}</textarea>`;else input=`<label>${label}</label><input ${attrs} type="${['number','integer'].includes(type)?'number':prop.format==='date'?'date':'text'}" ${type==='integer'?'step="1"':type==='number'?'step="any"':''} value="${esc(current)}">`;return `<div class="form-field">${input}${prop.description?`<div class="help">${esc(prop.description)}</div>`:''}</div>`;}).join('');}
const taskUI=createTaskCenterUI({getState:()=>({S,ui}),esc,icon,systemArt,avatar,btn,statusBadge,progressBar});
const setupUI=createAgentSetupUI({icon,systemArt,avatar,esc,btn,shell,getState:()=>({S,ui,categories})});
const authUI=createAuthConversationUI({getState:()=>({S,ui}),esc,icon,renderSocialLogin:()=>renderSocialLogin({showNotice:false})});
const voiceUI=createVoiceUI({getState:()=>({S,ui}),api,esc,icon,btn,shell,render,toast,persistDrafts});
const peopleUI=createPeopleUI({getState:()=>({S,ui}),api:authApi,esc,icon,btn,shell,render,toast,refresh,jumpMessage,showTask,officeUI:{load:()=>officeUI.load()},applyPreferences,avatar,systemArt,loadTaskPage});
const attachments=createChatAttachments({getState:()=>({S,ui}),api,esc,icon,render,persist:persistDrafts,toast});
attachments.bind();
async function openSecretarySource(r){
 await activateNetwork(r.workspace_id);
 if(r.kind==='message')await jumpMessage(r.conversation_id,r.id);
 else if(r.kind==='chat')await selectChat(r.id);
 else if(r.kind==='task')await showTask(r.id);
 else if(['file','work'].includes(r.kind))await officeUI.detail(r.kind,r.id);
}
const companionUI=createCompanionUI({api,esc,icon,toast,scope:()=>{const c=ui.view==='chat'?currentChat():null;return {workspace_id:S.workspace.id,workspace_name:channelLabel(S.workspace),conversation_id:c?.kind==='group'?c.id:null,conversation_name:c?.name};},navigate:openSecretarySource,goHome:async home=>{await activateNetwork(home.workspace_id);await selectChat(home.conversation_id);}});
const officeUI=createOfficeUI({attachments,getState:()=>({S,ui}),api,esc,icon,btn,shell,render,openModal,toast,selectChat,showTask,jumpMessage,formFields,refresh,loadTaskPage});
function searchResults(query){const q=query.trim().toLowerCase(),results=[];for(const c of S.chats)if(!q||(c.name+c.messages.map(m=>m.text).join('')).toLowerCase().includes(q))results.push({type:'chat',id:c.id,title:c.name,sub:'工作会话'});for(const a of S.agents)if(!q||(a.name+a.skills.join('')).toLowerCase().includes(q))results.push({type:'agent',id:a.id,title:a.name,sub:a.skills.join(' · ')});for(const t of S.tasks)if(q&&(t.title+t.request).toLowerCase().includes(q))results.push({type:'task',id:t.id,title:t.title,sub:statusNames[t.status]});if(q&&ui.modal?.serverQuery===query){const data=ui.modal.serverResults||{};for(const m of data.messages||[])results.push({type:'message',id:m.id,chat:m.conversation_id,title:m.text.slice(0,90),sub:m.conversation_name+' · 消息'});for(const t of data.tasks||[])if(!results.some(r=>r.type==='task'&&r.id===t.id))results.push({type:'task',id:t.id,title:t.title,sub:statusNames[t.status]});for(const [key,type]of [['files','file'],['work_items','work'],['resources','resource']])for(const r of data[key]||[])results.push({type,id:r.id,title:r.name||r.title,sub:{file:'文件与成果',work:'专题工作单',resource:'资源台账'}[type]});}return results.slice(0,60).map(r=>`<button class="search-result" data-action="search-result" data-kind="${r.type}" data-id="${r.id}" data-chat="${r.chat||''}"><span class="grow"><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></span><span class="badge">${r.type==='chat'?'会话':r.type==='agent'?'Agent':{task:'任务',message:'消息',file:'文件',work:'工作单',resource:'资源'}[r.type]||'结果'}</span></button>`).join('')||'<div class="empty">没有相关结果</div>';}
async function selectChat(id){if(!chatById(id))return;if(isArchived(id))ui.archiveOpen=true;if(id!==ui.chatId)voiceUI.cancel();if(ui.sidebarMode==='contacts')ui.chatSearch='';ui.chatId=id;ui.view='chat';ui.sidebarMode='chats';ui.mobileChat=true;ui.modal=null;ui.mentionOpen=false;ui.forceScroll=false;ui.messageAway=false;ui.newMessages=0;ui.inspectorTaskFilter='all';ui.resetInspectorScroll=true;if(innerWidth<=1050)ui.inspector=false;ui.taskId=S.tasks.filter(t=>t.chatId===id).at(-1)?.id||null;chatById(id).unread=0;render();await api(`/api/conversations/${id}/read`,{method:'POST',body:{}});}
async function showTask(id){const epoch=networkEpoch,sequence=++taskDetailSequence;const raw=await api('/api/tasks/'+encodeURIComponent(id));if(epoch!==networkEpoch||sequence!==taskDetailSequence)return;const fresh=adaptTask(raw),old=task(id);if(old)Object.assign(old,fresh);else S.tasks.push(fresh);const t=task(id);if(!['chat','tasks'].includes(ui.view))ui.view='tasks';ui.resetInspectorScroll=ui.taskId!==id||!ui.inspector;ui.focusInspector=innerWidth<=1050||['artifact','notifications'].includes(ui.modal?.type);ui.taskId=id;ui.inspector=true;ui.inspectorTab='task';ui.modal=null;ui.chatId=t.chatId;if(isArchived(t.chatId))ui.archiveOpen=true;if(ui.view==='chat')ui.mobileChat=true;else ui.taskSection='execution';render();if(ui.view==='tasks')loadTaskPage(false);}
async function ensureMember(agentId,cid){const c=chatById(cid);if(!c.members.includes(agentId)){await api(`/api/conversations/${cid}/members`,{method:'POST',body:{members:[agentId]}});await refresh();}}
async function chooseMention(id){
 const a=id===personalAlias.id?personalAlias:agent(id)||S.users.find(u=>u.id===id),cid=ui.chatId;if(!a||agent(id)&&!a.enabled)return;
 const field=document.getElementById('composer'),value=ui.drafts[cid]||'',caret=field?.selectionStart??value.length,start=value.lastIndexOf('@',caret-1);
 if(agent(id))await ensureMember(id,cid);else if(a!==personalAlias){const list=ui.humanMentions||={};list[cid]=[...new Set([...(list[cid]||[]),id])];}if(ui.chatId!==cid)return;
 const prefix=start<0?value+(value&&!/\s$/.test(value)?' ':''):value.slice(0,start);
 ui.drafts[cid]=prefix+'@'+a.name+' '+value.slice(start<0?value.length:caret);persistDrafts();ui.mentionOpen=false;render();const next=document.getElementById('composer');next?.focus({preventScroll:true});const position=prefix.length+a.name.length+2;next?.setSelectionRange(position,position);
}
function promptAgent(ids,sample=''){const selected=ids.map(agent).filter(a=>callableAgent(a)),value=ui.drafts[ui.chatId]||'',existing=new Set(draftRecipients().map(a=>a.id)),extra=selected.filter(a=>!existing.has(a.id)).map(a=>'@'+a.name).join(' ');ui.drafts[ui.chatId]=value+(value&&!/\s$/.test(value)?' ':'')+(extra?extra+' ':'')+sample;persistDrafts();ui.mentionOpen=false;render();const next=document.getElementById('composer');next?.focus({preventScroll:true});next?.setSelectionRange(next.value.length,next.value.length);}
function cleanInput(text,selected){return withoutAgentMentions(text,selected);}
async function sendMessage(){const c=currentChat(),value=(ui.drafts[c.id]||'').trim();if((!value&&!attachments.list(c.id).length)||ui.sending||ui.switching)return;const selected=[...new Map(findAgentMentions(value,mentionCatalog()).filter(m=>m.agent!==personalAlias).map(m=>[m.agent.id,m.agent])).values()];if(value&&!selected.length&&c.kind==='direct'&&agent(c.agentId))selected.push(agent(c.agentId));if(selected.some(a=>!callableAgent(a,c)))throw new Error('选中的 Agent 已停用或未共享到本群，请重新选择');for(const a of selected)await ensureMember(a.id,c.id);const text=cleanInput(value,selected);if(!text&&selected.some(a=>a.capabilities.length===1&&a.capabilities[0].input_schema.required?.includes('text')))throw new Error('请在 @ Agent 后写下要处理的内容');const calls=selected.map(a=>{const cap=printerChatCapability(a,text),props=cap.input_schema.properties||{};return {agent_id:a.id,capability_id:cap.id,input:{...(props.text?{text}:{})}};});if(calls.some(call=>{const cap=agent(call.agent_id).capabilities.find(c=>c.id===call.capability_id);const options=agent(call.agent_id).capabilities;return (options.length>1&&!options.some(c=>c.id==='printer.print'))||(cap.input_schema.required||[]).some(key=>key!=='text')||Object.keys(cap.input_schema.properties||{}).some(key=>key!=='text')||!cap.input_schema.properties?.text;})){openModal('parameters',{calls,text:value,cid:c.id});return;}await postMessage(c.id,value,calls);}
async function postMessage(cid,text,calls){
 if(ui.sending)return;
 const owner=S.user.id,mentions=(ui.humanMentions?.[cid]||[]).filter(id=>text.includes('@'+S.users.find(u=>u.id===id)?.name)),reply_to=ui.replyTargets[cid]?.id;
 ui.sending=true;render();
 try{
  const {ids:file_ids,keys:attachment_keys}=await attachments.upload(cid,owner);
  if(S.user?.id!==owner)return;
  const digest=JSON.stringify({cid,text,calls,mentions,file_ids,reply_to});
  if(ui.pendingSend?.digest!==digest)ui.pendingSend={digest,clientId:uid('send')};
  const result=await api('/api/conversations/'+cid+'/messages',{method:'POST',body:{text,calls,mentions,file_ids,attachment_keys,...(reply_to?{reply_to}:{}),client_id:ui.pendingSend.clientId}});
  if(S.user?.id!==owner)return;
  ui.drafts[cid]='';if(ui.replyTargets[cid]?.id===reply_to)delete ui.replyTargets[cid];
  if(ui.humanMentions)ui.humanMentions[cid]=[];
  attachments.sent(cid,owner);ui.pendingSend=null;
  if(ui.chatId===cid){ui.modal=null;ui.mentionOpen=false;ui.forceScroll=true;}
  await refresh();
  if(S.personalEnabled&&chatById(cid)?.kind==='group'&&findAgentMentions(text,[personalAlias]).length){toast('小智已收到，草稿会私下交给你');companionUI.refresh();}
  if(ui.chatId===cid&&result.task_ids?.length){ui.taskId=result.task_ids[0];ui.inspectorTab='task';if(innerWidth<=1050)toast(`已创建 ${result.task_ids.length} 个任务，可在当前对话中查看进度`);}
 }finally{ui.sending=false;render();}
}
const exampleManifest=()=>({schema_version:'1.0',agent_key:'example.text-worker',name:'独立文本 Agent',description:'在独立进程中运行，真实统计收到的文本。可把清单替换成其他业务或设备能力。',version:'1.0.0',metadata:{category:'business',icon:'research',color:'#62a99e'},capabilities:[{id:'text.statistics',name:'统计文本',effect:'read',input_schema:{type:'object',properties:{text:{type:'string',minLength:1,maxLength:16000}},required:['text'],additionalProperties:false},output_schema:{type:'object',properties:{characters:{type:'integer'},lines:{type:'integer'},summary:{type:'string'}},required:['characters','lines','summary'],additionalProperties:false}}]});
const llmUI=managedSetup({esc,btn,icon,shell,sharingFields:setupUI.sharingFields,api,render,openModal,refresh,getState:()=>({S,ui})});
const serviceUI=serviceApiUI({api,btn,shell,esc,openModal,render,refresh,getState:()=>({S,ui})});
const studio=studioUI({api,esc,btn,icon,shell,getState:()=>({S,ui}),openModal,render,refresh});
function newWizard(agentId){
 if(!agentId)return studio.open();
 const existing=agent(agentId),original=existing?structuredClone(existing.manifest):null;
 if(original){const parts=original.version.split('.').map(Number);original.version=`${parts[0]}.${parts[1]}.${parts[2]+1}`;}
 const draft=original?draftFromManifest(original):newAgentDraft();
 openModal('wizard',{step:0,mode:draft?'form':'json',formUnavailable:!!original&&!draft,draft:draft||newAgentDraft(),json:original?JSON.stringify(original,null,2):'',scope:'private',groups:[],groupQuery:'',activeCap:0,publishAgentId:agentId||null});
}
function sharingSubmitState(){const m=ui.modal;if(!m)return;const submit=document.querySelector('.modal-footer [data-action="save-share"],.modal-footer [data-action="register-agent"]');if(submit)submit.disabled=!!(m.busy||m.loading||m.loadFailed||!m.publishAgentId&&(m.scope==='groups'&&!m.groups?.length||m.scope==='members'&&!m.member_ids?.length));const count=document.querySelector('.sharing-selected-count');if(count)count.textContent=`已选 ${(m.groups||[]).length} 个`;}
async function openSharing(agentId){const a=agent(agentId);if(!a?.owned)return;openModal('share',{agentId,scope:a.scope,groups:[...a.groups],groupQuery:'',loading:true});const m=ui.modal;try{const result=await api(`/api/agents/${agentId}/sharing`);if(ui.modal!==m)return;m.scope=result.scope;m.groups=result.groups;m.member_ids=result.member_ids||[];m.loading=false;ui.focusModal=true;render();}catch(e){if(ui.modal!==m)return;m.loading=false;m.loadFailed=true;m.error=e.message;render();}}
async function advanceAgentSetup(){const m=ui.modal;if(m?.type!=='wizard'||m.busy)return;m.error='';m.previewJson=false;try{
 if(m.mode==='form'&&m.step===0){validateAgentBasics(m.draft);m.step=1;ui.focusModal=true;ui.resetModalScroll=true;render();return;}
 m.busy=true;render();const manifest=m.mode==='form'?manifestFromDraft(m.draft):JSON.parse(m.json);const result=await api('/api/agents/validate',{method:'POST',body:{manifest}});m.manifest=result.manifest;m.step++;ui.focusModal=true;ui.resetModalScroll=true;
 }catch(e){m.error=e instanceof SyntaxError?'清单不是有效的 JSON，请检查后重试':e.message;ui.resetModalScroll=true;}finally{m.busy=false;render();}}
function updateAgentField(el){const m=ui.modal;if(m?.type!=='wizard')return false;
 if(el.dataset.agentBasic){m.draft[el.dataset.agentBasic]=el.value;return true;}
 if(el.hasAttribute('data-agent-json')){m.json=el.value;return true;}
 if(el.dataset.capField){m.draft.capabilities[Number(el.dataset.capIndex)][el.dataset.capField]=el.value;if(el.dataset.capField==='name'){const tab=document.querySelector(`.capability-tabs [data-index="${el.dataset.capIndex}"]`);if(tab)tab.textContent=el.value||'能力 '+(Number(el.dataset.capIndex)+1);}return true;}
 if(el.dataset.schemaProp){const field=m.draft.capabilities[Number(el.dataset.capIndex)][el.dataset.schemaSide][Number(el.dataset.schemaRow)];field[el.dataset.schemaProp]=el.type==='checkbox'?el.checked:el.value;return true;}
 return false;
}
async function copy(value,message='已复制'){try{await navigator.clipboard.writeText(value);toast(message);}catch{toast('无法直接复制，请选中文本手动复制');}}
function download(name,content,type='text/plain;charset=utf-8'){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name.replace(/[\\/]/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
async function handleAction(action,d,event){if(ui.modal?.busy&&ui.modal.type!=='workspace'&&['close-modal','overlay','wizard-back','agent-mode','agent-select-cap','agent-add-cap','agent-remove-cap','agent-add-field','agent-remove-field'].includes(action))return;if(await serviceUI.action(action,d))return;if(await studio.action(action,d))return;if(await llmUI.action(action,d))return;if(await peopleUI.action(action,d,event))return;if(await voiceUI.action(action,d,event))return;if(await officeUI.action(action,d,event))return;switch(action){
 case 'remove-chat-attachment':attachments.remove(ui.chatId,d.id);break;
 case 'auth-intent':navigateAuth(f=>chooseAuthMode(f,d.mode));break;
 case 'auth-edit':navigateAuth(f=>editAuthField(f,d.field));break;
 case 'auth-back':navigateAuth(backAuthFlow);break;
 case 'auth-retry-session':if(!ui.authBusy&&!ui.authSocialBusy){ui.authBusy=true;render();try{const session=await authApi('/api/session');ui.authMode=session.auth_mode;ui.authProviders=session.login_providers||ui.authProviders;ui.authSessionUser=session.user||null;clearAuthFeedback();}catch(e){ui.authError=e.message;ui.authErrorCode=e.code||'';ui.authConnectionError=true;}finally{ui.authBusy=false;render();}}break;
 case 'auth-enter-network':if(!ui.authBusy)await enterAuthNetwork(d.id);break;
 case 'auth-switch-account':if(!ui.authBusy){ui.authBusy=true;render();try{await authApi('/api/auth/logout',{method:'POST',body:{}});ui.authFlow=createAuthFlow();ui.authSessionUser=null;clearAuthFeedback();ui.authShowPassword=false;ui.authComposing=false;ui.authFocusInput=true;}catch(e){ui.authError=e.message;}finally{ui.authBusy=false;render();}}break;
 case 'auth-retry-networks':if(!ui.authBusy)await loadAuthNetworks(ui.authFlow);break;
 case 'auth-preview-return':if(!ui.authBusy&&!ui.authSocialBusy&&ui.authSessionUser)await resumeAuthSession(ui.authSessionUser);break;
 case 'social-login':{
  if(ui.authBusy||ui.authSocialBusy)break;const provider=ui.authProviders.find(p=>p.id===d.provider);if(!provider)break;
  clearAuthFeedback();
  if(!provider.enabled){ui.authSocialNotice=`${provider.label}快捷登录尚未开通，请先使用邮箱登录。`;render();break;}
  const secret=document.getElementById('auth-password');if(secret)secret.value='';ui.authSocialBusy=provider.id;render();
  try{const result=await authApi(`/api/auth/oauth/${provider.id}/start`,{method:'POST',body:{}}),url=new URL(result.authorization_url),origins={wechat:'https://open.weixin.qq.com',google:'https://accounts.google.com',apple:'https://appleid.apple.com'};if(url.origin!==origins[provider.id])throw new Error('授权地址无效，请稍后重试。');location.assign(url.href);}
  catch(e){ui.authSocialBusy='';ui.authSocialNotice=e.message;render();}break;
 }
 case 'auth-theme':S.settings.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';localStorage.setItem('zhiwu-ui-preferences',JSON.stringify(S.settings));applyTheme();syncAuthTheme();break;
 case 'auth-password':{
  ui.authShowPassword=!ui.authShowPassword;const field=document.getElementById('auth-password'),button=document.getElementById('auth-password-toggle');
  if(field)field.type=ui.authShowPassword?'text':'password';
  if(button){button.innerHTML=icon(ui.authShowPassword?'eyeoff':'eye');button.setAttribute('aria-label',ui.authShowPassword?'隐藏密码':'显示密码');button.setAttribute('aria-pressed',String(ui.authShowPassword));}
  field?.focus({preventScroll:true});break;
 }

 case 'nav':taskDetailSequence++;ui.view=d.view;ui.modal=null;ui.mentionOpen=false;if(innerWidth<=1050)ui.inspector=false;if(d.view==='chat'&&innerWidth<=720)ui.mobileChat=false;ui.messageAway=false;ui.newMessages=0;render();officeUI.load();peopleUI.loadDashboard();if(d.view==='tasks')await loadTaskPage(true);break;
 case 'chat':await selectChat(d.id);break;
 case 'sidebar-mode':ui.sidebarMode=d.mode==='contacts'?'contacts':'chats';ui.chatSearch='';render();break;
 case 'reply-message':{if(ui.sending)break;const c=currentChat(),m=(historyWindows.get(c.id)?.messages||c.messages).find(m=>m.id===d.id);if(!m)break;ui.replyTargets[c.id]={id:m.id,sender:m.sender,name:person(m.sender).name,text:(m.text||(m.fileIds?.length?'[附件] '+(m.files?.[0]?.name||officeUI.fileName(m.fileIds[0])||'文件'):'')).slice(0,500)};persistDrafts();render();document.getElementById('composer')?.focus({preventScroll:true});break;}
 case 'cancel-reply':delete ui.replyTargets[ui.chatId];persistDrafts();render();document.getElementById('composer')?.focus({preventScroll:true});break;
 case 'secretary-source':{const list=historyWindows.get(ui.chatId)?.messages||currentChat()?.messages||[],r=list.find(m=>m.id===d.message)?.sources?.[Number(d.index)];if(r)await openSecretarySource(r);break;}
 case 'give-file-to-pet':{const label=ui.modal?.doc?.name||'引用文件';ui.modal=null;render();companionUI.attach({workspace_id:S.workspace.id,file_id:d.id,label});break;}
 case 'give-to-pet':{const m=currentChat()?.messages.find(x=>x.id===d.id);companionUI.attach({workspace_id:S.workspace.id,message_id:d.id,label:m?.text?.slice(0,65)||'引用的消息'});break;}
 case 'quote-source':await jumpMessage(d.chat,d.id);break;
 case 'archive-toggle':{
  const header=event.target.closest('.archive-folder');
  if(!event.detail||!header?.hasAttribute('data-dragged'))setArchiveExpanded(!ui.archiveOpen);
  break;
 }

 case 'chat-filter':ui.chatFilter=d.filter;render();break;
 case 'inspector-task-filter':ui.inspectorTaskFilter=d.filter;render();break;
 case 'open-chat-tasks':ui.focusInspector=innerWidth<=1050;ui.resetInspectorScroll=!ui.inspector;ui.inspector=true;ui.inspectorTab='task';render();break;
 case 'latest-messages':{if(historyWindows.has(ui.chatId)){historyWindows.delete(ui.chatId);ui.forceScroll=true;render();markVisibleRead();}const el=document.getElementById('messages');if(el)el.scrollTop=el.scrollHeight;ui.messageAway=false;ui.newMessages=0;syncLatestButton();break;}
 case 'remove-mention':{const a=mentionCatalog().find(entry=>entry.id===d.id);if(!a)break;ui.drafts[ui.chatId]=withoutAgentMentions(ui.drafts[ui.chatId]||'',[a],mentionCatalog());render();document.getElementById('composer')?.focus({preventScroll:true});break;}
 case 'back-chats':ui.mobileChat=false;ui.inspector=false;render();break;
 case 'new-group':openModal('new-group',{name:'',members:d.agent?[d.agent]:[]});break;
 case 'create-group':{const m=ui.modal;if(m.busy||!m.name?.trim())break;m.busy=true;render();const result=await api('/api/conversations',{method:'POST',body:{workspace_id:S.workspace.id,name:m.name,members:(m.members||[]).map(realId)}});await refresh();await selectChat(result.id);toast('群聊已创建');break;}
 case 'invite':openModal('invite');break;
 case 'invite-one':await api(`/api/conversations/${ui.chatId}/members`,{method:'POST',body:{members:[realId(d.id)]}});ui.modal=null;await refresh();ui.inspector=true;ui.inspectorTab='members';render();toast('成员已加入');break;
 case 'toggle-inspector':ui.focusInspector=!ui.inspector&&innerWidth<=1050;ui.inspector=!ui.inspector;render();break;
 case 'close-inspector':ui.inspector=false;render();(document.getElementById('task-open-'+ui.taskId)||document.querySelector('.chat-detail-toggle')||document.querySelector('.rail-button.active'))?.focus({preventScroll:true});break;
 case 'inspector-tab':ui.resetInspectorScroll=true;ui.inspectorTab=d.tab;render();break;
 case 'members':ui.resetInspectorScroll=true;ui.focusInspector=innerWidth<=1050;ui.inspector=true;ui.inspectorTab='members';render();break;
 case 'send':await sendMessage();break;
 case 'send-parameters':{const m=ui.modal;if(Object.keys(m.jsonErrors||{}).length)throw new Error('JSON 参数格式不正确，请检查后再提交');await postMessage(m.cid,m.text,m.calls);break;}
 case 'prompt':{
  const cid=ui.chatId;
  if(agent(d.id)?.runtime==='managed_llm'){
   const {examples}=await api('/api/agents/'+d.id+'/model-examples?conversation_id='+encodeURIComponent(cid));
   if(ui.chatId!==cid||ui.view!=='chat')break;
   if(examples.length){openModal('llm-examples',{agentId:d.id,cid,examples});break;}
  }
  promptAgent([d.id]);break;
 }
 case 'choose-model-example':{const m=ui.modal;ui.modal=null;if(ui.chatId===m.cid)promptAgent([m.agentId],m.examples[d.index]||'');else render();break;}
 case 'multi-prompt':promptAgent(currentChat().members.filter(id=>callableAgent(agent(id))).slice(0,3));break;
 case 'open-mentions':{if(innerWidth<=1050)ui.inspector=false;const value=ui.drafts[ui.chatId]||'';ui.drafts[ui.chatId]=value+(value&&!/\s$/.test(value)?' ':'')+'@';ui.mentionOpen=true;ui.mentionQuery='';ui.mentionIndex=0;render();const el=document.getElementById('composer');el?.focus();el?.setSelectionRange(el.value.length,el.value.length);break;}
 case 'mention':await chooseMention(d.id);break;
 case 'close-modal':{const channelMenu=ui.modal?.type==='workspace';if(ui.modal?.type==='task-input'&&innerWidth<=1050&&ui.inspector)ui.focusInspector=true;if(ui.modal?.type==='token')ui.modal.token='';ui.modal=null;render();if(channelMenu)document.querySelector('.workspace-switch')?.focus();break;}
 case 'overlay':if(event.target===event.target.closest('.modal-overlay')){if(ui.modal?.type==='workspace'){await handleAction('close-modal',{},event);break;}if(ui.modal?.type==='task-input'&&innerWidth<=1050&&ui.inspector)ui.focusInspector=true;ui.modal=null;render();}break;
 case 'help':openModal('help');break;
 case 'workspace':{if(ui.sending){toast('消息正在发送，请稍后切换频道');break;}if(ui.modal?.type==='workspace'){ui.modal=null;render();break;}openModal('workspace',{workspaces:[],query:'',busy:true});const menu=ui.modal;if(S.personalEnabled)await companionUI.ready();const result=await api('/api/workspaces');if(ui.modal===menu){menu.workspaces=result.workspaces;menu.busy=false;render();}break;}
 case 'open-create-network':openModal('create-network',{name:''});break;
 case 'open-join-network':openModal('join-network',{joinCode:''});break;
 case 'create-network':{const m=ui.modal;m.busy=true;render();const result=await api('/api/workspaces',{method:'POST',body:{name:m.name}});m.busy=false;await activateNetwork(result.workspace.id);toast('频道已创建，已进入独立网络');break;}
 case 'switch-workspace':await activateNetwork(d.id);break;
 case 'join-workspace':{const m=ui.modal;m.busy=true;render();const result=await api('/api/workspaces/join',{method:'POST',body:{code:m.joinCode}});m.busy=false;await activateNetwork(result.workspace_id);toast('已加入「'+channelLabel(S.workspace)+'」');break;}
 case 'create-invitation':{const result=await api('/api/invitations',{method:'POST',body:{workspace_id:S.workspace.id}});openModal('invitation',{code:result.code,expires:result.expires_at});break;}
 case 'copy-invitation':await copy(ui.modal.code,'频道编号和邀请码已复制');break;
 case 'logout':attachments.clearLocal();voiceUI.cancel();peopleUI.reset();await authApi('/api/auth/logout',{method:'POST',body:{}});feed?.close();feed=null;ui.modal=null;networkEpoch++;ui.workspaceId='';ui.humanMentions={};ui.draftFiles={};try{localStorage.removeItem('zhiwu-drafts-'+S.user.id);}catch{}draftOwner=null;historyWindows.clear();officeUI.reset();ui.taskPage=null;ui.drafts={};ui.replyTargets={};ui.pendingSend=null;sessionStorage.removeItem('zhiwu-active-workspace');S.user=null;ui.authSessionUser=null;ui.authFlow=createAuthFlow();clearAuthFeedback();ui.authShowPassword=false;ui.authFocused=false;ui.authComposing=false;render();break;
 case 'notifications':openModal('notifications');break;
 case 'task':await showTask(d.id);break;
 case 'back-to-chat':await selectChat(d.id);break;
 case 'start-task':ui.view='chat';ui.mobileChat=true;if(innerWidth<=1050)ui.inspector=false;render();document.getElementById('composer')?.focus();break;
 case 'task-open-chat':{let t=task(d.id);if(!t){await showTask(d.id);t=task(d.id);}if(t)await jumpMessage(t.chatId,t.messageId);break;}
 case 'task-page-next':ui.taskCursors.push(ui.taskPage?.next_cursor);await loadTaskPage(false);break;
 case 'task-page-previous':ui.taskCursors.pop();await loadTaskPage(false);break;
 case 'task-load-events':await loadTaskEvents(d.id);break;
 case 'task-clear':ui.taskFilter='all';ui.taskSearch='';ui.taskChatFilter='';ui.taskMine=false;await loadTaskPage(true);break;
 case 'task-filter':ui.taskFilter=d.filter;await loadTaskPage(true);break;
 case 'task-layout':ui.taskLayout=d.layout;render();break;
 case 'confirm-print':{const t=task(d.id);if(!t)break;await api('/api/service-agents/confirm-print',{method:'POST',body:{task_id:t.id,revision:t.revision}});await refresh();toast('已记录你现场确认出纸');break;}
 case 'pause-task':case 'resume-task':case 'cancel-task':await api(`/api/tasks/${d.id}/control`,{method:'POST',body:{action:action.split('-')[0]}});await refresh();toast('任务状态已更新');break;
 case 'task-input':{const t=task(d.id);if(t?.status==='waiting_approval'&&t.agents.includes('pet_'+S.user.id)){if(innerWidth<=1050){ui.inspector=false;render();}await companionUI.review(t.id);break;}if(t&&taskAction(t,{userId:S.user.id,role:S.role}).action==='task-input'){ui.resetInspectorScroll=ui.taskId!==t.id;ui.taskId=t.id;ui.chatId=t.chatId;if(innerWidth>1050)ui.inspector=true;openModal('task-input',{taskId:d.id,input:{},approval:t.status==='waiting_approval',revision:t.revision});}break;}
 case 'submit-signal':{const m=ui.modal;if(m.busy)break;if(d.decision!=='rejected'&&Object.keys(m.jsonErrors||{}).length)throw new Error('JSON 参数格式不正确，请检查后再提交');m.signalId||=uid('signal');m.busy=true;render();await api(`/api/tasks/${m.taskId}/signals`,{method:'POST',body:{signal_id:m.signalId,revision:m.revision,payload:m.input,...(m.approval?{decision:d.decision,comment:m.comment||''}:{})}});ui.modal=null;ui.focusInspector=innerWidth<=1050&&ui.inspector;await refresh();toast(d.decision==='rejected'?'已退回，意见已发到原对话':d.decision==='approved'?'已批准，Agent 正在继续处理':'已提交，Agent 正在继续处理');break;}
 case 'artifact':if(task(d.id)?.artifact)openModal('artifact',{taskId:d.id});break;
 case 'download-artifact':{const t=task(d.id);download(t.artifact.name,t.artifact.content);break;}
 case 'agent-tab':ui.agentTab=d.tab;render();break;
 case 'agent-filter':ui.agentFilter=d.filter;render();break;
 case 'agent-detail':openModal('agent',{agentId:d.id});break;
 case 'join-agent':openModal('join',{agentId:d.id});break;
 case 'join-to-group':await ensureMember(d.agent,d.id);await selectChat(d.id);toast('Agent 已加入群聊');break;
 case 'dm-agent':case 'dm-person':{if(ui.openingContact)break;const a=action==='dm-agent'?agent(d.id):S.users.find(u=>u.id===d.id);if(!a)break;ui.openingContact=a.id;render();try{const result=await api('/api/conversations',{method:'POST',body:{workspace_id:S.workspace.id,kind:'direct',name:a.name,members:[a.id]}});await refresh();await selectChat(result.id);}finally{ui.openingContact='';render();}break;}
 case 'install-agent':await api(`/api/agents/${d.id}/install`,{method:'POST',body:{}});await refresh();toast('已添加到我的 Agent');break;
 case 'share-agent':await openSharing(d.id);break;
 case 'save-share':{const m=ui.modal;if(m.busy||m.loading||m.loadFailed)break;m.busy=true;m.error='';render();try{await api(`/api/agents/${m.agentId}/sharing`,{method:'POST',body:{scope:m.scope,groups:m.scope==='groups'?m.groups:[],member_ids:m.scope==='members'?m.member_ids:[]}});ui.modal=null;await refresh();toast('共享范围已更新');}finally{m.busy=false;}break;}
 case 'toggle-agent':await api(`/api/agents/${d.id}/enabled`,{method:'POST',body:{enabled:!agent(d.id).enabled}});await refresh();toast('Agent 状态已更新');break;
 case 'connect-agent':await studio.open();break;
 case 'agent-next':await advanceAgentSetup();break;
 case 'wizard-back':ui.modal.step=Math.max(0,ui.modal.step-1);ui.modal.error='';ui.modal.previewJson=false;ui.focusModal=true;ui.resetModalScroll=true;render();break;
 case 'agent-mode':if(d.mode==='llm'&&!S.managedLlmEnabled){toast('请在智物 Node 服务使用托管模型');break;}if(d.mode==='form'&&ui.modal.formUnavailable)break;ui.modal.mode=d.mode;ui.modal.error='';render();break;
 case 'agent-json-example':ui.modal.json=JSON.stringify(exampleManifest(),null,2);render();break;
 case 'agent-select-cap':ui.modal.activeCap=Number(d.index);ui.modal.error='';render();break;
 case 'agent-add-cap':{const m=ui.modal;if(m.draft.capabilities.length>=16)break;const used=new Set(m.draft.capabilities.map(c=>c.id));let n=1;while(used.has('capability.'+n))n++;m.draft.capabilities.push(newCapability(n));m.activeCap=m.draft.capabilities.length-1;m.error='';ui.focusModal=true;render();break;}
 case 'agent-remove-cap':{const m=ui.modal;if(m.draft.capabilities.length<=1)break;m.draft.capabilities.splice(Number(d.index),1);m.activeCap=Math.min(Number(d.index),m.draft.capabilities.length-1);render();break;}
 case 'agent-add-field':{const fields=ui.modal.draft.capabilities[Number(d.index)][d.side];fields.push({key:'',label:'',type:'string',required:false,description:'',choices:''});render();break;}
 case 'agent-remove-field':ui.modal.draft.capabilities[Number(d.index)][d.side].splice(Number(d.row),1);render();break;
 case 'agent-preview-json':ui.modal.previewJson=!ui.modal.previewJson;render();break;
 case 'register-agent':{const m=ui.modal;if(m.busy||m.step!==2)break;m.busy=true;m.error='';render();try{
 if(m.publishAgentId){await api(`/api/agents/${m.publishAgentId}/versions`,{method:'POST',body:{manifest:m.manifest}});ui.modal=null;ui.agentFilter='all';ui.agentSearch='';await refresh();toast('新版本已发布');}
 else{const result=await api('/api/agents',{method:'POST',body:{workspace_id:S.workspace.id,manifest:m.manifest,scope:m.scope,groups:m.scope==='groups'?m.groups:[],member_ids:m.scope==='members'?m.member_ids:[]}});await refresh();ui.view='agents';ui.agentTab='manage';ui.agentFilter='all';ui.agentSearch='';openModal('token',{agentId:result.agent_id,token:result.token});}
 }finally{m.busy=false;}break;}
 case 'token-visibility':ui.modal.reveal=!ui.modal.reveal;render();break;
 case 'token-help':ui.modal.helpExpanded=!ui.modal.helpExpanded;render();break;
 case 'token-done':ui.modal.token='';ui.modal=null;ui.view='agents';ui.agentTab='manage';render();break;
 case 'copy-token':await copy(ui.modal.token,'凭证已复制，请放入 Agent 进程配置');break;
 case 'download-agent-env':download('agent-connection.env',`ZW_PLATFORM_URL=${location.origin}\nZW_AGENT_TOKEN=${ui.modal.token}\n# 私有 Site 的服务访问凭证另行配置\nZW_SITES_SERVICE_TOKEN=\n`);break;
 case 'token-join':ui.modal.token='';openModal('join',{agentId:d.id});break;
 case 'rotate-token':openModal('rotate',{agentId:d.id});break;
 case 'confirm-rotate':{const result=await api(`/api/agents/${d.id}/token`,{method:'POST',body:{}});await refresh();openModal('token',{agentId:d.id,token:result.token});break;}
 case 'manifest':openModal('manifest',{agentId:d.id,json:JSON.stringify(agent(d.id).manifest,null,2)});break;
 case 'publish-version':if(agent(d.id)?.runtime==='service_api')await serviceUI.open(d.id);else if(agent(d.id)?.runtime==='studio')await studio.action('studio-connections',d);else if(agent(d.id)?.runtime==='managed_llm')await llmUI.edit(agent(d.id));else newWizard(d.id);break;
 case 'save-version':await api(`/api/agents/${ui.modal.agentId}/versions`,{method:'POST',body:{manifest:JSON.parse(ui.modal.json)}});ui.modal=null;await refresh();toast('新版本已发布');break;
 case 'download-manifest':download(agent(d.id).name+'-manifest.json',JSON.stringify(agent(d.id).manifest,null,2),'application/json');break;
 case 'search':openModal('search',{query:''});break;
 case 'search-result':if(d.kind==='chat')await selectChat(d.id);else if(d.kind==='message')await jumpMessage(d.chat,d.id);else if(['file','work','resource'].includes(d.kind))await officeUI.detail(d.kind,d.id);else if(d.kind==='agent')openModal('agent',{agentId:d.id});else{ui.view='tasks';await showTask(d.id);}break;
 case 'refresh':await refresh();break;
 case 'older-messages':await loadOlder();break;
 case 'newer-messages':await loadNewer();break;
}}
// Limit pull gestures to the disclosure so the chat list keeps its native scrolling.
let archivePull=null;
document.addEventListener('pointerdown',event=>{
 const header=event.target.closest('.archive-folder');
 if(!header||!event.isPrimary||event.button!==0)return;
 header.removeAttribute('data-dragged');
 archivePull={header,id:event.pointerId,x:event.clientX,y:event.clientY};
 header.setPointerCapture(event.pointerId);
});
document.addEventListener('pointerup',event=>{
 if(archivePull?.id!==event.pointerId)return;
 const {header,x,y}=archivePull;
 archivePull=null;
 const dy=event.clientY-y,dx=event.clientX-x;
 if(!header.isConnected||Math.max(Math.abs(dy),Math.abs(dx))<20)return;
 header.setAttribute('data-dragged','');
 if(Math.abs(dy)>Math.abs(dx))setArchiveExpanded(dy>0);
});
document.addEventListener('lostpointercapture',event=>{
 if(archivePull?.id===event.pointerId)archivePull=null;
});
document.addEventListener('click',async event=>{const el=event.target.closest('[data-action]');if(!el||el.disabled||ui.switching)return;try{await handleAction(el.dataset.action,el.dataset,event);}catch(error){if(ui.modal){ui.modal.error=error instanceof SyntaxError?'JSON 格式不正确，请检查后再提交':error.message;ui.modal.busy=false;if(ui.modal.type==='task-input')ui.focusModal=true;render();}else toast(error.message);}});
document.addEventListener('submit',async event=>{
 if(event.target.id==='people-password-form'){event.preventDefault();peopleUI.action('people-password-save',{},event);return;}
 if(event.target.id!=='auth-form')return;event.preventDefault();if(ui.authBusy||ui.authSocialBusy||ui.authComposing)return;
 const f=ui.authFlow,input=authInput(f),field=input&&document.getElementById(input.id);if(!field)return;
 clearAuthFeedback();
 if(f.step!=='password'){try{advanceAuthFlow(f,field.value);ui.authShowPassword=false;ui.authFocusInput=true;}catch(e){ui.authError=e.message;ui.authFocusInput=true;}render();return;}
 let credentials;try{credentials=authCredentials(f,field.value);}catch(e){ui.authError=e.message;ui.authFocusInput=true;render();return;}
 field.value='';ui.authBusy=true;ui.authFocused=false;ui.authShowPassword=false;f.step='verifying';render();
 try{const result=await authApi('/api/auth/'+f.mode,{method:'POST',body:credentials});f.user=result.user;f.step='networks';await loadAuthNetworks(f);}
 catch(e){if(ui.authFlow===f){f.step=f.user?'networks':'password';ui.authError=['NETWORK_ERROR','REQUEST_TIMEOUT'].includes(e.code)?f.mode==='register'?'连接中断，暂未确认注册结果。请重试；若提示邮箱已注册，可以直接登录。':e.code==='REQUEST_TIMEOUT'?'验证超时，请重新输入密码后重试。':'连接暂时中断，邮箱和称呼已保留。恢复后请重新输入密码。':e.message;ui.authErrorCode=e.code||'';ui.authFocusInput=!f.user;}}
 finally{credentials=null;ui.authBusy=false;render();}
});
function exitAuthPreview(){ui.authPreview=false;const url=new URL(location.href);url.searchParams.delete('login');history.replaceState(null,'',url.pathname+url.search+url.hash);}
function authNetworkFailure(f,error){ui.authError=recoverAuthSession(f,error);ui.authErrorCode=error.code||'';if(!f.user){ui.authSessionUser=null;ui.authShowPassword=false;ui.authFocusInput=true;}}
async function resumeAuthSession(user){const secret=document.getElementById('auth-password');if(secret)secret.value='';ui.authFlow=createAuthFlow();ui.authFlow.user=user;ui.authFlow.step='networks';ui.authShowPassword=false;ui.authComposing=false;await loadAuthNetworks(ui.authFlow,{resume:true});}
async function loadAuthNetworks(f,{resume=false}={}){
 if(!f.user||f.loadingNetworks)return;ui.authBusy=true;clearAuthFeedback();f.step='networks';f.loadingNetworks=true;render();
 try{const session=await authApi('/api/session');if(ui.authFlow!==f)return;if(!session.user||session.user.id!==f.user.id){const error=new Error('账号状态已变化');error.code='ACCOUNT_CHANGED';throw error;}const result=await authApi('/api/workspaces');if(ui.authFlow!==f)return;f.workspaces=result.workspaces;if(session.preferences?.defaultWorkspaceId&&f.workspaces.some(w=>w.id===session.preferences.defaultWorkspaceId))ui.workspaceId=session.preferences.defaultWorkspaceId;f.loadingNetworks=false;if(!f.workspaces.length)throw new Error('暂时没有可进入的频道，请稍后重试。');if(resume||f.workspaces.length===1)await enterAuthNetwork((resume&&f.workspaces.find(w=>w.id===ui.workspaceId)||f.workspaces[0]).id);else{ui.authFocusInput=false;render();}}
 catch(e){if(ui.authFlow===f)authNetworkFailure(f,e);}
 finally{f.loadingNetworks=false;ui.authBusy=false;if(ui.authFlow===f)render();}
}
async function enterAuthNetwork(workspaceId){
 const f=ui.authFlow;if(!f.user||f.entering||!f.workspaces.some(w=>w.id===workspaceId))return;
 f.entering=true;f.selectedWorkspaceId=workspaceId;f.step='entering';ui.authBusy=true;clearAuthFeedback();render();
 try{const data=await authApi('/api/bootstrap?workspace_id='+encodeURIComponent(workspaceId));if(ui.authFlow!==f)return;if(data.user.id!==f.user.id){const error=new Error('账号状态已变化');error.code='ACCOUNT_CHANGED';throw error;}f.step='success';render();
  await new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion: reduce)').matches?0:350));if(ui.authFlow!==f)return;
  networkEpoch++;feed?.close();feed=null;appliedSequence=++refreshSequence;if(draftOwner&&draftOwner!==data.user.id){ui.drafts={};ui.replyTargets={};ui.humanMentions={};ui.draftFiles={};ui.pendingSend=null;historyWindows.clear();readCursors.clear();messageScrolls.clear();taskScrolls.clear();}officeUI.reset();ui.modal=null;ui.view='chat';ui.chatId=null;ui.taskId=null;ui.taskPage=null;ui.mobileChat=false;ui.inspector=false;ui.sidebarMode='chats';ui.archiveOpen=false;ui.chatFilter='all';ui.authFocusInput=false;S.user=data.user;ui.loading=false;ui.authBusy=false;ui.authFocused=false;ui.authError='';ui.authShowPassword=false;ui.authFlow=createAuthFlow();exitAuthPreview();adapt(data);restoreDrafts();markVisibleRead();document.documentElement.dataset.authArrival='true';render();connectFeed();officeUI.load();setTimeout(()=>delete document.documentElement.dataset.authArrival,450);
 }catch(e){if(ui.authFlow===f)authNetworkFailure(f,e);}
 finally{f.entering=false;ui.authBusy=false;if(ui.authFlow===f)render();}
}
function updateParameter(el){const m=ui.modal;if(!m)return;let value=el.type==='checkbox'?el.checked:['integer','number'].includes(el.dataset.parameterType)?el.value===''?undefined:Number(el.value):el.value;if(['object','array'].includes(el.dataset.parameterType)){try{value=JSON.parse(el.value);}catch{value=el.value;}}const target=el.dataset.parameterKind==='call'?m.calls[Number(el.dataset.parameterIndex)].input:m.input;if(value===undefined)delete target[el.dataset.parameterName];else target[el.dataset.parameterName]=value;}
document.addEventListener('input',event=>{const el=event.target;if(serviceUI.input(el)||studio.input(el))return;if(llmUI.input(el))return;if(peopleUI.input(el))return;if(officeUI.input(el))return;if(updateAgentField(el))return;if(el.hasAttribute('data-sharing-search')&&ui.modal){ui.modal.groupQuery=el.value;document.querySelector('.sharing-group-list').innerHTML=setupUI.renderGroups(ui.modal,'sharing');return;}if(el.form?.id==='auth-form'){rememberAuthInput(ui.authFlow,el.value);ui.authFocused=true;updateAuthScene();return;}if(el.id==='chat-library-search'&&ui.modal?.type==='office-attach'){ui.modal.query=el.value;render();return;}if(el.id==='composer'){ui.drafts[ui.chatId]=el.value;persistDrafts();const match=el.value.slice(0,el.selectionStart).match(/(?:^|\s)@([^\s@]*)$/);ui.mentionOpen=!!match;ui.mentionQuery=match?.[1]||'';ui.mentionIndex=0;updateMentionPopup();document.querySelector('.send-button').disabled=ui.sending||(!el.value.trim()&&!attachments.list(ui.chatId).length);return;}if(el.id==='channel-search'&&ui.modal){ui.modal.query=el.value;render();return;}if(el.id==='chat-search'){ui.chatSearch=el.value;document.getElementById('chat-list').innerHTML=renderSidebarList();return;}if(el.id==='agent-search'){ui.agentSearch=el.value;render();return;}if(el.id==='task-search'){ui.taskSearch=el.value;clearTimeout(taskSearchTimer);taskSearchTimer=setTimeout(()=>loadTaskPage(true),250);return;}if(el.id==='global-search-input'){ui.modal.query=el.value;clearTimeout(globalSearchTimer);globalSearchTimer=setTimeout(()=>loadSearch(el.value),220);return;}if(el.dataset.modalField&&ui.modal){ui.modal[el.dataset.modalField]=el.value;if(el.id==='group-name'){const submit=document.querySelector('[data-action="create-group"]');if(submit)submit.disabled=!el.value.trim()||ui.modal.busy;}}if(el.dataset.parameterName)updateParameter(el);if(el.dataset.jsonInput&&ui.modal){(ui.modal.jsonDrafts||={})[el.id]=el.value;try{const value=JSON.parse(el.value);delete (ui.modal.jsonErrors||{})[el.id];if(el.dataset.jsonInput==='call')ui.modal.calls[Number(el.dataset.index)].input=value;else ui.modal.input=value;ui.modal.error='';}catch{(ui.modal.jsonErrors||={})[el.id]=true;ui.modal.error='JSON 参数格式不正确';}}});
document.addEventListener('change',async event=>{const el=event.target,m=ui.modal;if(serviceUI.input(el,true)||await studio.file(el)||studio.input(el,true))return;if(llmUI.input(el,true))return;if(await peopleUI.avatarInput(el))return;if(await voiceUI.fileInput(el))return;if(peopleUI.input(el))return;if(officeUI.input(el,true))return;if(['task-chat-filter','task-sort','task-mine'].includes(el.id)){if(el.id==='task-chat-filter')ui.taskChatFilter=el.value;else if(el.id==='task-sort')ui.taskSort=el.value;else ui.taskMine=el.checked;await loadTaskPage(true);return;}if(el.id==='agent-manifest-file'&&m?.type==='wizard'){const file=el.files?.[0];if(!file)return;if(file.size>120000){m.error='清单文件不能超过 120 KB';render();return;}try{m.json=await file.text();m.error='';}catch{m.error='无法读取文件，请重试或直接粘贴清单';}if(ui.modal===m)render();return;}if(el.dataset.audienceMember&&m){m.member_ids=toggleRecipient(m.member_ids,el);sharingSubmitState();return;}if(el.hasAttribute('data-sharing-scope')&&m){m.scope=el.value;m.error='';render();return;}if(updateAgentField(el)){if(el.tagName==='SELECT')render();return;}if(el.dataset.groupMember&&m){const set=new Set(m.members);el.checked?set.add(el.dataset.groupMember):set.delete(el.dataset.groupMember);m.members=[...set];}if(el.dataset.shareGroup&&m){const set=new Set(m.groups||[]);el.checked?set.add(el.dataset.shareGroup):set.delete(el.dataset.shareGroup);m.groups=[...set];sharingSubmitState();}if(el.dataset.parameterName)updateParameter(el);if(el.dataset.callCapability&&m){const i=Number(el.dataset.callCapability),call=m.calls[i],cap=agent(call.agent_id).capabilities.find(c=>c.id===el.value);call.capability_id=cap.id;call.input=cap.input_schema.properties?.text?{text:cleanInput(m.text,m.calls.map(c=>agent(c.agent_id)))}:{};render();}});
document.addEventListener('compositionstart',event=>{if(event.target.form?.id==='auth-form')ui.authComposing=true;});
document.addEventListener('compositionend',event=>{if(event.target.form?.id==='auth-form')setTimeout(()=>ui.authComposing=false,0);});
document.addEventListener('focusin',event=>{if(event.target.closest('#auth-form')){ui.authFocused=true;updateAuthScene();}});
document.addEventListener('focusout',event=>{if(event.target.closest('#auth-form')&&!event.relatedTarget?.closest('#auth-form')){ui.authFocused=false;updateAuthScene();}});
window.addEventListener('message',event=>{
 const frame=document.querySelector('.pdf-reading-frame');
 if(frame&&event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='zhiwu:close-pdf')handleAction('close-modal',{});
});
const studioCardMime='application/vnd.zhiwu.studio-card';
document.addEventListener('dragstart',e=>{
 const card=e.target.closest('.studio-ability[draggable="true"]');if(card)e.dataTransfer.setData(studioCardMime,card.dataset.id);
});
document.addEventListener('dragover',e=>{
 const chat=e.target.closest('.studio-chat');if(!chat||!e.dataTransfer.types.some(t=>t==='Files'||t===studioCardMime))return;
 e.preventDefault();e.dataTransfer.dropEffect='copy';chat.classList.add('studio-drop');
});
document.addEventListener('dragleave',e=>{
 const chat=e.target.closest('.studio-chat');if(chat&&!chat.contains(e.relatedTarget))chat.classList.remove('studio-drop');
});
document.addEventListener('drop',e=>{
 const chat=e.target.closest('.studio-chat');if(!chat)return;e.preventDefault();chat.classList.remove('studio-drop');
 const card=e.dataTransfer.getData(studioCardMime);
 if(card)handleAction('studio-drop-card',{id:card},e);else if(e.dataTransfer.files.length)studio.attach([...e.dataTransfer.files]);
});
document.addEventListener('keydown',event=>{if(event.target.id==='studio-note'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();if(!event.repeat&&!document.getElementById('studio-send')?.disabled)handleAction('studio-send',{},event);return;}if(event.key==='Escape'){if(ui.modal?.type==='studio'&&ui.modal.panel){const panel=ui.modal.panel;handleAction('studio-panel',{panel:''},event);document.querySelector('[data-action="studio-panel"][data-panel="'+panel+'"]')?.focus();return;}const options=document.querySelector('.pdf-file-actions details[open]');if(options){options.open=false;options.querySelector('summary').focus();return;}}if(!S.user&&event.target.matches('[role=tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const root=event.target.closest('[role=tablist]'),items=[...root.querySelectorAll('[role=tab]')];let i=items.indexOf(event.target);i=event.key==='Home'?0:event.key==='End'?items.length-1:(i+(event.key==='ArrowLeft'?-1:1)+items.length)%items.length;const next=items[i];handleAction(next.dataset.action,next.dataset,event);document.getElementById(next.id)?.focus();return;}if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&S.user){event.preventDefault();voiceUI.cancel();peopleUI.clearSecrets();openModal('search',{query:''});return;}if(event.key==='Escape'){if(ui.modal?.busy&&ui.modal.type!=='workspace'){event.preventDefault();return;}if(ui.modal){voiceUI.cancel();peopleUI.clearSecrets();const channelMenu=ui.modal.type==='workspace';if(ui.modal.type==='task-input'&&innerWidth<=1050&&ui.inspector)ui.focusInspector=true;ui.modal=null;render();if(channelMenu)document.querySelector('.workspace-switch')?.focus();}else if(ui.mentionOpen){ui.mentionOpen=false;updateMentionPopup();}else if(innerWidth<=1050&&ui.inspector){ui.inspector=false;render();(document.getElementById('task-open-'+ui.taskId)||document.querySelector('.chat-detail-toggle')||document.querySelector('.rail-button.active'))?.focus({preventScroll:true});}return;}if(ui.inspector&&!ui.modal&&innerWidth<=1050&&event.key==='Tab'){const elements=[...document.querySelectorAll('.inspector button:not(:disabled),.inspector summary,.inspector a,.inspector input')].filter(el=>el.getClientRects().length);if(!elements.includes(document.activeElement)||!event.shiftKey&&document.activeElement===elements.at(-1)){event.preventDefault();elements[0]?.focus();}else if(event.shiftKey&&document.activeElement===elements[0]){event.preventDefault();elements.at(-1)?.focus();}return;}if(ui.modal&&event.key==='Tab'){const elements=[...document.querySelectorAll('.modal button:not(:disabled),.modal input,.modal select,.modal textarea,.modal a,.modal summary,.modal iframe')].filter(e=>!e.disabled&&e.getClientRects().length);if(!elements.includes(document.activeElement)){event.preventDefault();elements[0]?.focus();}else if(event.shiftKey&&document.activeElement===elements[0]){event.preventDefault();elements.at(-1)?.focus();}else if(!event.shiftKey&&document.activeElement===elements.at(-1)){event.preventDefault();elements[0]?.focus();}return;}if(event.target.id==='composer'&&!event.isComposing){if(ui.mentionOpen&&['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const length=mentionOptions().length;ui.mentionIndex=(ui.mentionIndex+(event.key==='ArrowDown'?1:-1)+length)%Math.max(length,1);updateMentionPopup();return;}if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();const next=ui.mentionOpen&&mentionOptions()[ui.mentionIndex];if(ui.mentionOpen&&!next)return;(next?chooseMention(next.id):sendMessage()).catch(e=>toast(e.message));}}});
async function loadOlder(){const base=currentChat(),window=historyWindows.get(base.id),c=window||base,before=c.messages[0]?.seq,epoch=networkEpoch;if(!before||ui.loadingOlder)return;ui.loadingOlder=true;try{const result=await api(`/api/conversations/${base.id}/messages?before=${before}`);if(epoch!==networkEpoch)return;if(!result.messages.length){if(window)window.has_before=false;else c.historyExhausted=true;render();toast('已加载全部历史消息');return;}const older=result.messages.map(adaptMessage),el=document.getElementById('messages'),height=el?.scrollHeight||0,top=el?.scrollTop||0;c.messages=mergeById(older,c.messages).sort((a,b)=>a.seq-b.seq);if(window)window.has_before=result.messages.length===100;ui.forceScroll=false;render();const next=document.getElementById('messages');if(next&&ui.chatId===base.id)next.scrollTop=top+next.scrollHeight-height;}finally{ui.loadingOlder=false;}}
async function loadNewer(){const c=currentChat(),window=historyWindows.get(c.id),epoch=networkEpoch;if(!window||ui.loadingOlder)return;ui.loadingOlder=true;try{const result=await api(`/api/conversations/${c.id}/messages?after=${window.messages.at(-1)?.seq||0}`);if(epoch!==networkEpoch)return;window.messages=mergeById(window.messages,result.messages.map(adaptMessage)).sort((a,b)=>a.seq-b.seq);window.has_after=result.messages.length===100;render();}finally{ui.loadingOlder=false;}}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{if(S.settings.theme==='system')applyTheme();});matchMedia('(max-width:1050px)').addEventListener('change',event=>{if(event.matches)ui.inspector=false;render();});
document.addEventListener('scroll',event=>{const el=event.target;if(el.id!=='messages')return;ui.messageAway=el.scrollHeight-el.scrollTop-el.clientHeight>=80;if(!ui.messageAway)ui.newMessages=0;messageScrolls.set(el.dataset.chatId,{top:el.scrollTop,bottom:!ui.messageAway});syncLatestButton();},true);
document.addEventListener('click',event=>{if(ui.mentionOpen&&!event.target.closest('.composer-box')&&!event.target.closest('[data-action="open-mentions"]')){ui.mentionOpen=false;updateMentionPopup();}});
setInterval(()=>{if(S.user&&ui.connection!=='connected'&&!document.hidden)refresh();},5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.user)refresh();});
const historyWindows=new Map();let draftOwner=null,taskPageSequence=0,taskDetailSequence=0,taskSearchTimer,globalSearchTimer;
function persistDrafts(){if(!S.user)return;try{localStorage.setItem('zhiwu-drafts-'+S.user.id,JSON.stringify({drafts:ui.drafts,replyTargets:ui.replyTargets,humanMentions:ui.humanMentions||{},draftFiles:ui.draftFiles||{},updated_at:Date.now()}));}catch{}}
function restoreDrafts(){if(!S.user||draftOwner===S.user.id)return;draftOwner=S.user.id;try{const value=readDrafts(localStorage.getItem('zhiwu-drafts-'+S.user.id));if(value)Object.assign(ui,value);}catch{}}
function adaptReply(ref,map=localId){return ref?{id:ref.id,text:ref.text,sender:ref.sender_id?map(ref.sender_id):'system'}:null;}
function adaptMessage(m){const meta=typeof m.metadata==='string'?JSON.parse(m.metadata):m.metadata||{};return {id:m.id,seq:m.seq,sender:m.sender_id?localId(m.sender_id):'system',text:m.text,time:clock(m.created_at),createdAt:m.created_at,sources:meta.sources||[],taskIds:meta.task_ids||[],artifactTaskId:meta.artifact_task_id,fileIds:meta.file_ids||[],files:meta.files||[],replyTo:adaptReply(meta.reply_to)};}
async function jumpMessage(cid,mid){ui.inspector=false;await selectChat(cid);if(!document.getElementById('message-'+mid)){const epoch=networkEpoch,result=await api(`/api/conversations/${cid}/messages?around=${encodeURIComponent(mid)}`);if(epoch!==networkEpoch||ui.chatId!==cid)return;historyWindows.set(cid,{...result,messages:result.messages.map(adaptMessage)});ui.forceScroll=false;render();}ui.inspector=false;const target=document.getElementById('message-'+mid);if(target){target.scrollIntoView({block:'center',behavior:'instant'});target.classList.add('task-origin');target.tabIndex=-1;target.focus({preventScroll:true});ui.messageAway=true;syncLatestButton();}}
async function loadTaskPage(reset=false){if(!S.workspace||ui.taskSection==='work')return;if(reset)ui.taskCursors=[''];ui.taskCursors||=[''];const wid=S.workspace.id,query=taskQuery(ui,wid,ui.taskCursors.at(-1));if(ui.taskPage?.pendingQuery===query)return;const seq=++taskPageSequence;ui.taskPage={...ui.taskPage,pendingQuery:query,loading:true,error:''};render();try{const result=await api('/api/tasks?'+query);if(seq!==taskPageSequence||S.workspace?.id!==wid)return;for(const raw of result.tasks){const fresh=adaptTask(raw),old=task(fresh.id);if(old){fresh.events=mergeById(old.events,fresh.events,'key').sort((a,b)=>(a.seq||0)-(b.seq||0));Object.assign(old,fresh);}else S.tasks.push(fresh);}ui.taskPage={...result,ids:result.tasks.map(t=>t.id),query,loading:false};render();}catch(e){if(seq!==taskPageSequence)return;ui.taskPage={...ui.taskPage,loading:false,pendingQuery:null,error:e.message};render();}}
async function loadTaskEvents(id){const t=task(id);if(!t||ui.eventsLoading)return;ui.eventsLoading=true;try{const result=await api(`/api/tasks/${id}/events?before=${Math.min(...t.events.map(e=>e.seq||Number.MAX_SAFE_INTEGER))}`),events=result.events.map(e=>({key:e.event_key,seq:e.seq,type:e.type,payload:e.payload,timestamp:e.created_at}));t.events=mergeById(events,t.events,'key').sort((a,b)=>(a.seq||0)-(b.seq||0));t.eventsTotal=result.total;render();}finally{ui.eventsLoading=false;}}
async function loadSearch(query){const m=ui.modal,wid=S.workspace?.id;if(m?.type!=='search'||!wid)return;try{const result=await api('/api/search?workspace_id='+wid+'&q='+encodeURIComponent(query));if(ui.modal!==m||m.query!==query||S.workspace?.id!==wid)return;m.serverResults=result;m.serverQuery=query;const root=document.querySelector('.search-results');if(root)root.innerHTML=searchResults(query);}catch(e){if(ui.modal===m){m.error=e.message;render();}}}
window.addEventListener('pagehide',persistDrafts);
render();boot();
