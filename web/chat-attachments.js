// Keep file bytes on this device until Send. localStorage only contains draft metadata.
const LIMIT=8, MAX_BYTES=8*1024*1024, WEEK=7*86400000;
let database;
function openDraftStore(){
 if(!database){database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('zhiwu-chat-attachments',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('files',{keyPath:'key'}).createIndex('updated','updated');
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 }).catch(error=>{database=null;throw error;});}
 return database;
}
async function storedFile(mode,operation){
 const db=await openDraftStore();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('files',mode),request=operation(tx.objectStore('files'));
  tx.oncomplete=()=>resolve(request?.result);tx.onabort=tx.onerror=()=>reject(tx.error||new Error('草稿存储不可用'));
 });
}
export function fileType(name){
 const ext=String(name).split('.').length>1?String(name).split('.').pop().toUpperCase():'';
 if(['PNG','JPG','JPEG','WEBP','GIF','HEIC'].includes(ext))return {tone:'image',label:ext==='JPEG'?'JPG':ext};
 if(ext==='PDF')return {tone:'pdf',label:ext};
 if(['DOC','DOCX','MD','TXT','RTF'].includes(ext))return {tone:'doc',label:ext};
 if(['XLS','XLSX','CSV','TSV'].includes(ext))return {tone:'sheet',label:ext};
 if(['PPT','PPTX','KEY'].includes(ext))return {tone:'slides',label:ext};
 return {tone:'other',label:/^[A-Z0-9]{1,6}$/.test(ext)?ext:'文件'};
}
export function fileSize(size){
 if(!Number.isFinite(size))return '';
 if(size<1024)return size+' B';
 if(size<1024*1024)return Math.ceil(size/1024)+' KB';
 return +(size/1048576).toFixed(1)+' MB';
}
export function createChatAttachments({getState,api,esc,icon,render,persist,toast}){
 const live=new Map(),progress=new Map();
 const state=()=>getState(),list=cid=>state().ui.draftFiles?.[cid]||[];
 function set(cid,items){(state().ui.draftFiles||={})[cid]=items;persist();}
 const localKey=(owner,key)=>owner+'/'+key;
 function forget(owner,f){
  if(!f.key)return;
  const key=localKey(owner,f.key),local=live.get(key);
  if(local?.url)URL.revokeObjectURL(local.url);
  live.delete(key);progress.delete(key);storedFile('readwrite',s=>s.delete(key)).catch(()=>{});
 }
 function clearLocal(){for(const entry of live.values())if(entry.url)URL.revokeObjectURL(entry.url);live.clear();progress.clear();}
 function prune(){storedFile('readwrite',s=>{
  const cursor=s.index('updated').openCursor(IDBKeyRange.upperBound(Date.now()-WEEK));cursor.onsuccess=()=>{if(cursor.result){cursor.result.delete();cursor.result.continue();}};
 }).catch(()=>{});}
 function add(cid,files){
  const {S,ui}=state();if(!S.user||ui.sending||ui.switching||!cid)return;
  const items=[...list(cid)],errors=[];
  for(const file of files){
   if(items.length>=LIMIT){errors.push('每条消息最多 8 个附件');break;}
   if(!file.size||file.size>MAX_BYTES){errors.push(file.name+(!file.size?' 是空文件':' 超过 8 MB'));continue;}
   if(file.name.length>160){errors.push('文件名过长，请缩短后重试');continue;}
   const key=crypto.randomUUID(),id=localKey(S.user.id,key);
   const url=/^image\/(png|jpeg|webp|gif)$/.test(file.type)?URL.createObjectURL(file):null;
   live.set(id,{file,url});items.push({key,name:file.name,size:file.size});
   storedFile('readwrite',s=>s.put({key:id,file,updated:Date.now()})).catch(()=>{});
  }
  set(cid,items);render();document.getElementById('composer')?.focus({preventScroll:true});
  if(errors.length)toast(errors.join('；'));
 }
 function addShared(cid,file){
  const items=list(cid);
  if(items.some(f=>f.id===file.id))return;
  if(items.length>=LIMIT)throw new Error('每条消息最多 8 个附件');
  set(cid,[...items,{id:file.id,name:file.name,size:file.version?.size}]);
 }
 function remove(cid,id){
  if(state().ui.sending)return;
  const item=list(cid).find(f=>(f.key||f.id)===id);
  if(item){forget(state().S.user.id,item);set(cid,list(cid).filter(f=>f!==item));render();document.getElementById('composer')?.focus({preventScroll:true});}
 }
 function badge(f,url=''){
  const {tone,label}=fileType(f.name);
  return url?'<img class="attachment-thumb" src="'+esc(url)+'" alt="">':'<span aria-hidden="true" class="attachment-badge" data-tone="'+tone+'">'+esc(label)+'</span>';
 }
 function tray(cid){
  const {ui,S}=state(),entries=list(cid);
  if(!entries.length)return '';
  return '<div class="attachment-tray" role="list" aria-label="待发送附件">'+entries.map(f=>{
   const id=f.key||f.id,key=localKey(S.user.id,f.key),stage=progress.get(key);
   const subtitle=stage==='uploading'?'正在上传…':stage==='failed'?'上传失败 · 重新发送可重试':fileSize(f.size)||'会话文件';
   return '<div class="attachment-chip" role="listitem" data-state="'+(stage||'ready')+'">'+badge(f,live.get(key)?.url)+'<span class="attachment-copy"><strong title="'+esc(f.name)+'">'+esc(f.name)+'</strong><small>'+esc(subtitle)+'</small></span><button type="button" data-action="remove-chat-attachment" data-id="'+esc(id)+'" title="移除附件" aria-label="移除 '+esc(f.name)+'" '+(ui.sending?'disabled':'')+'>'+icon('x')+'</button></div>';
  }).join('')+'</div>';
 }
 async function upload(cid,owner){
  const files=list(cid).slice(),keys=[];
  const ids=[];
  for(const f of files){
   if(state().S.user?.id!==owner)throw new Error('账号已切换');
   if(!f.key){ids.push(f.id);continue;}
   keys.push(f.key);
   if(!f.id){
    const key=localKey(owner,f.key);
    try{
     const file=live.get(key)?.file||(await storedFile('readonly',s=>s.get(key)).catch(()=>null))?.file;
     if(!file)throw new Error('请移除并重新选择「'+f.name+'」');
     progress.set(key,'uploading');render();
     const form=new FormData();form.append('file',file,f.name);form.append('key',f.key);
     const saved=await api('/api/conversations/'+encodeURIComponent(cid)+'/attachments',{method:'POST',body:form});
     if(state().S.user?.id!==owner)throw new Error('账号已切换');
     f.id=saved.id;progress.delete(key);persist();
    }catch(error){progress.set(key,'failed');throw error;}
   }
   ids.push(f.id);
  }
  return {ids,keys};
 }
 function sent(cid,owner){for(const f of list(cid))forget(owner,f);set(cid,[]);}
 function bind(){
  const picker=document.getElementById('chat-file-picker');let target;
  document.addEventListener('click',event=>{
   if(!event.target.closest('[data-action="pick-chat-files"]'))return;
   const {S,ui}=state();if(!ui.sending&&!ui.switching&&S.user){target={owner:S.user.id,cid:ui.chatId};picker.value='';picker.click();}
  });
  picker.addEventListener('change',()=>{if(target?.owner===state().S.user?.id&&target?.cid===state().ui.chatId)add(target.cid,Array.from(picker.files||[]));picker.value='';});
  const fileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  function pane(e){return !state().ui.modal&&e.target.closest?.('.chat-pane');}
  document.addEventListener('dragover',e=>{const el=pane(e);if(!el||!fileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';el.classList.add('file-drag-over');});
  document.addEventListener('dragleave',e=>{const el=pane(e);if(el&&!el.contains(e.relatedTarget))el.classList.remove('file-drag-over');});
  document.addEventListener('drop',e=>{const el=pane(e);if(!el||!fileDrag(e))return;e.preventDefault();el.classList.remove('file-drag-over');add(state().ui.chatId,Array.from(e.dataTransfer.files));});
  document.addEventListener('paste',e=>{if(e.target.id!=='composer'||!e.clipboardData?.files.length)return;e.preventDefault();add(state().ui.chatId,Array.from(e.clipboardData.files));});
  prune();
 }
 return {tray,badge,list,addShared,remove,sent,upload,bind,clearLocal};
}
