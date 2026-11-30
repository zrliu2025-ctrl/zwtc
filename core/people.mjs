import {dashboardSnapshot} from './dashboard.mjs';
import {assetScopeSql} from './access-scope.mjs';
import {body,fail,id,json,now,one,rows,run,statement,text,parse,changeStatement} from './util.mjs';

export const preferenceDefaults={theme:'light',density:'compact',notifyMentions:true,notifyTasks:true,defaultWorkspaceId:null};
export function normalizePreferences(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'INVALID_PREFERENCES','设置格式不正确');
 const value={...preferenceDefaults,...input};
 if(!['light','dark','system'].includes(value.theme)||!['compact','comfortable'].includes(value.density)||typeof value.notifyMentions!=='boolean'||typeof value.notifyTasks!=='boolean'||value.defaultWorkspaceId!==null&&(typeof value.defaultWorkspaceId!=='string'||value.defaultWorkspaceId.length>100))fail(400,'INVALID_PREFERENCES','外观、提醒或默认频道设置不正确');
 return Object.fromEntries(Object.keys(preferenceDefaults).map(key=>[key,value[key]]));
}
function avatarBytes(value){
 if(value===null||value==='')return null;if(typeof value!=='string'||value.length>100000)fail(400,'INVALID_AVATAR','头像需为小于 70 KB 的 PNG、JPEG 或 WebP 图片');
 const match=value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);if(!match)fail(400,'INVALID_AVATAR','请选择 PNG、JPEG 或 WebP 图片');
 let bytes;try{bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));}catch{fail(400,'INVALID_AVATAR','头像图片无法读取');}
 const kind=match[1],valid=bytes.length>=12&&(kind==='png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:kind==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP');if(!valid||bytes.length>70*1024)fail(400,'INVALID_AVATAR','头像文件格式或大小不正确');return {bytes,type:'image/'+kind};
}
export function createPeople({db,services,authMode}){
 async function ensure(uid){const stamp=now();await db.batch([statement(db,'INSERT OR IGNORE INTO user_profiles(user_id,updated_at) VALUES(?,?)',[uid,stamp]),statement(db,'INSERT OR IGNORE INTO user_preferences(user_id,settings,updated_at) VALUES(?,\'{}\',?)',[uid,stamp])]);}
 async function preferences(uid){const saved=await one(db,'SELECT settings FROM user_preferences WHERE user_id=?',uid);return normalizePreferences({...preferenceDefaults,...parse(saved?.settings,{})});}
 async function publicUser(uid){const p=await one(db,'SELECT p.id,p.name,u.department,u.job_title,u.bio,u.avatar_data IS NOT NULL has_avatar,u.updated_at FROM principals p LEFT JOIN user_profiles u ON u.user_id=p.id WHERE p.id=?',uid);return p?{id:p.id,name:p.name,department:p.department||'',job_title:p.job_title||'',bio:p.bio||'',avatar_url:p.has_avatar?`/api/users/${encodeURIComponent(p.id)}/avatar?v=${p.updated_at}`:null}:null;}
 async function me(uid){await ensure(uid);const p=await one(db,'SELECT p.id,p.name,u.*,a.email FROM principals p JOIN user_profiles u ON u.user_id=p.id LEFT JOIN local_accounts a ON a.user_id=p.id WHERE p.id=?',uid);return {profile:{id:p.id,name:p.name,email:p.email||'',department:p.department,jobTitle:p.job_title,bio:p.bio,avatarUrl:p.avatar_data?`/api/users/${encodeURIComponent(p.id)}/avatar?v=${p.updated_at}`:null},preferences:await preferences(uid),revision:p.revision,auth:{mode:authMode,passwordEnabled:!!p.email}};}
 async function saveMe(user,data){
  await ensure(user.id);const old=await one(db,'SELECT u.*,p.name FROM user_profiles u JOIN principals p ON p.id=u.user_id WHERE u.user_id=?',user.id);if(!Number.isInteger(data.revision)||data.revision!==old.revision)fail(409,'SETTINGS_CHANGED','设置已在其他页面更新，请重新载入后再保存');
  const profile=data.profile??{};if(!profile||typeof profile!=='object'||Array.isArray(profile))fail(400,'INVALID_PROFILE','个人资料格式不正确');const name=text(profile.name??old.name,'昵称',50),department=text(profile.department??old.department,'部门',80,false),jobTitle=text(profile.jobTitle??old.job_title,'岗位',80,false),bio=text(profile.bio??old.bio,'简介',200,false),avatar=profile.avatarData===undefined?old.avatar_data:profile.avatarData||null;if(profile.avatarData!==undefined)avatarBytes(avatar);
  if(profile.avatarData!==undefined&&profile.avatarData!==null&&typeof profile.avatarData!=='string')fail(400,'INVALID_AVATAR','头像图片格式不正确');if(data.preferences!==undefined&&(!data.preferences||typeof data.preferences!=='object'||Array.isArray(data.preferences)))fail(400,'INVALID_PREFERENCES','设置格式不正确');const prefs=normalizePreferences({...await preferences(user.id),...(data.preferences??{})});if(prefs.defaultWorkspaceId)await services.member(prefs.defaultWorkspaceId,user.id);
  const stamp=now(),mutation=id('profile'),guard='EXISTS(SELECT 1 FROM user_profiles WHERE user_id=? AND mutation_key=?)',args=[user.id,mutation],publicChanged=name!==old.name||department!==old.department||jobTitle!==old.job_title||bio!==old.bio||avatar!==old.avatar_data,networks=await rows(db,'SELECT workspace_id FROM workspace_members WHERE user_id=?',user.id);
  const result=await db.batch([statement(db,'UPDATE user_profiles SET department=?,job_title=?,bio=?,avatar_data=?,revision=revision+1,mutation_key=?,updated_at=? WHERE user_id=? AND revision=?',[department,jobTitle,bio,avatar,mutation,stamp,user.id,old.revision]),statement(db,`UPDATE principals SET name=? WHERE id=? AND ${guard}`,[name,user.id,...args]),statement(db,`UPDATE user_preferences SET settings=?,updated_at=? WHERE user_id=? AND ${guard}`,[JSON.stringify(prefs),stamp,user.id,...args]),...networks.map(w=>statement(db,`INSERT INTO changes(id,workspace_id,audience_user_id,type,entity_id,created_at) SELECT ?,?,?,'user.updated',?,? WHERE ${guard}`,[id('chg'),w.workspace_id,publicChanged?null:user.id,user.id,stamp,...args]))]);if(!result[0].meta.changes)fail(409,'SETTINGS_CHANGED','设置已更新，请重新载入后再保存');return me(user.id);
 }
 async function conversationSettings(uid,wid){return Object.fromEntries((await rows(db,'SELECT p.* FROM conversation_preferences p JOIN conversations c ON c.id=p.conversation_id JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.principal_id=p.user_id WHERE p.user_id=? AND c.workspace_id=?',uid,wid)).map(p=>[p.conversation_id,{pinnedAt:p.pinned_at,muted:!!p.muted,archived:!!p.archived}]));}
 async function bookmarkedIds(uid,wid){return (await rows(db,'SELECT b.message_id FROM message_bookmarks b JOIN messages m ON m.id=b.message_id JOIN conversations c ON c.id=m.conversation_id JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.principal_id=b.user_id WHERE b.user_id=? AND c.workspace_id=? ORDER BY b.created_at DESC LIMIT 1000',uid,wid)).map(b=>b.message_id);}
 async function route(request,url,user){const path=url.pathname,method=request.method;let match;
  if(path==='/api/me'){if(method==='GET')return json(await me(user.id));if(method==='POST')return json(await saveMe(user,await body(request)));}
  if((match=path.match(/^\/api\/users\/([^/]+)\/avatar$/))&&method==='GET'){const uid=match[1];if(uid!==user.id&&!await one(db,'SELECT 1 FROM workspace_members mine JOIN workspace_members theirs ON mine.workspace_id=theirs.workspace_id WHERE mine.user_id=? AND theirs.user_id=?',user.id,uid))fail(404,'AVATAR_NOT_FOUND','头像不存在');const saved=await one(db,'SELECT avatar_data,updated_at FROM user_profiles WHERE user_id=?',uid);if(!saved?.avatar_data)fail(404,'AVATAR_NOT_FOUND','头像不存在');const avatar=avatarBytes(saved.avatar_data);return new Response(avatar.bytes,{headers:{'Content-Type':avatar.type,'Cache-Control':'private, max-age=60','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});}
  if((match=path.match(/^\/api\/conversations\/([^/]+)\/preferences$/))&&method==='POST'){
   const c=await services.conversation(match[1],user.id),data=await body(request);
   for(const key of ['pinned','muted','archived']){
    if(data[key]!==undefined&&typeof data[key]!=='boolean')fail(400,'INVALID_PREFERENCES','会话设置格式不正确');
   }
   const stamp=now(),pinned=data.pinned===undefined?null:data.pinned?stamp:0;
   const muted=data.muted===undefined?null:Number(data.muted),archived=data.archived===undefined?null:Number(data.archived);
   const [saved]=await db.batch([statement(db,`INSERT INTO conversation_preferences(user_id,conversation_id,pinned_at,muted,archived,updated_at)
    SELECT ?,?,COALESCE(?,0),COALESCE(?,0),COALESCE(?,0),? WHERE EXISTS(SELECT 1 FROM conversation_members WHERE principal_id=? AND conversation_id=?)
    ON CONFLICT(user_id,conversation_id) DO UPDATE SET
     pinned_at=CASE WHEN ? IS NULL THEN pinned_at WHEN excluded.pinned_at>0 AND pinned_at>0 THEN pinned_at ELSE excluded.pinned_at END,
     muted=COALESCE(?,muted),archived=COALESCE(?,archived),updated_at=excluded.updated_at RETURNING *`,
    [user.id,c.id,pinned,muted,archived,stamp,user.id,c.id,pinned,muted,archived]),
    changeStatement(db,{workspaceId:c.workspace_id,conversationId:c.id,audienceUserId:user.id,type:'conversation.preferences',entityId:c.id})]);
   const pref=saved.results[0];if(!pref)fail(404,'CONVERSATION_NOT_FOUND','会话已不可用');
   return json({pinnedAt:pref.pinned_at,muted:!!pref.muted,archived:!!pref.archived});
  }
  if((match=path.match(/^\/api\/messages\/([^/]+)\/bookmark$/))&&method==='POST'){const m=await one(db,'SELECT id,conversation_id FROM messages WHERE id=?',match[1]);if(!m)fail(404,'MESSAGE_NOT_FOUND','消息不存在');const c=await services.conversation(m.conversation_id,user.id),data=await body(request);if(typeof data.bookmarked!=='boolean')fail(400,'INVALID_BOOKMARK','请选择收藏或取消收藏');await db.batch([data.bookmarked?statement(db,'INSERT OR IGNORE INTO message_bookmarks(user_id,message_id,created_at) VALUES(?,?,?)',[user.id,m.id,now()]):statement(db,'DELETE FROM message_bookmarks WHERE user_id=? AND message_id=?',[user.id,m.id]),changeStatement(db,{workspaceId:c.workspace_id,conversationId:c.id,audienceUserId:user.id,type:'message.bookmark',entityId:m.id})]);return json({bookmarked:data.bookmarked});}
  if(path==='/api/bookmarks'&&method==='GET'){const w=await services.workspaceFor(user.id,url.searchParams.get('workspace_id')),q=text(url.searchParams.get('q')||'','关键词',200,false),items=await rows(db,"SELECT m.id,m.seq,m.text,m.created_at,m.conversation_id,c.name conversation_name,p.name sender_name,b.created_at bookmarked_at FROM message_bookmarks b JOIN messages m ON m.id=b.message_id JOIN conversations c ON c.id=m.conversation_id JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.principal_id=b.user_id LEFT JOIN principals p ON p.id=m.sender_id WHERE b.user_id=? AND c.workspace_id=? AND INSTR(LOWER(m.text||' '||c.name),LOWER(?))>0 ORDER BY b.created_at DESC LIMIT 100",user.id,w.id,q);return json({items});}
  if(path==='/api/dashboard'&&method==='GET'){const w=await services.workspaceFor(user.id,url.searchParams.get('workspace_id'));return json(await dashboardSnapshot({db,userId:user.id,workspaceId:w.id}));}
  return null;
 }
 return {route,me,preferences,publicUser,conversationSettings,bookmarkedIds};
}
