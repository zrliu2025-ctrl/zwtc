import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../server/node.mjs';
import {fileType,fileSize} from '../web/chat-attachments.js';

test('附件草稿样式兼容旧文件和无扩展名文件',()=>{
 assert.deepEqual(fileType('模型.2026.PDF'),{tone:'pdf',label:'PDF'});assert.equal(fileType('README').label,'文件');
 assert.equal(fileSize(5900),'6 KB');assert.equal(fileSize(undefined),'');
});

test('聊天附件仅在消息提交时向目标会话可见，支持纯附件、失败重试及私聊',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chat-files-')),app=await startServer({port:0,databasePath:join(dir,'chat.sqlite'),references:false});
 t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
 async function req(path,user,data){
  const form=data instanceof FormData;
  const r=await fetch(app.url+path,{method:data?'POST':'GET',headers:{'x-zhiwu-client':'web',...(user?{cookie:user.cookie}:{}),...(!form&&data?{'content-type':'application/json'}:{})},body:form?data:JSON.stringify(data)});
  return {status:r.status,data:r.headers.get('content-type').includes('application/json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function user(name){const r=await req('/api/auth/register',null,{email:name+'@test.example',password:'Test-Attachment-12',name});assert.equal(r.status,200);return {...r.data,cookie:r.cookie};}
 const a=await user('writer'),b=await user('reader'),c=await user('other');
 const wid=a.workspace_id;
 for(const u of [b,c]){const invitation=await req('/api/invitations',a,{workspace_id:wid});assert.ok((await req('/api/workspaces/join',u,{code:invitation.data.code})).status<300);}
 const privateChat=(await req('/api/conversations',a,{workspace_id:wid,name:'私聊',kind:'direct',members:[b.user.id]})).data.id;
 const other=(await req('/api/conversations',a,{workspace_id:wid,name:'另一个会话',members:[c.user.id]})).data.id;
 const key=crypto.randomUUID();
 const upload=(scope,key,content='附件正文')=>{const f=new FormData();f.append('file',new Blob([content]),'报告.txt');f.append('key',key);return req('/api/conversations/'+scope+'/attachments',a,f);};
 const one=await upload(privateChat,key);assert.equal(one.status,201,JSON.stringify(one.data));const id=one.data.id;
 assert.equal(one.data.scope,'private');assert.equal((await upload(privateChat,key)).data.id,id);
 assert.equal((await upload(privateChat,key,'其他内容')).status,409);
 assert.equal((await req('/api/files/'+id,b)).status,404);
 const send=(cid,body)=>req('/api/conversations/'+cid+'/messages',a,{client_id:crypto.randomUUID(),text:'',file_ids:[id],attachment_keys:[key],...body});
 assert.equal((await send(other)).status,400);
 assert.equal((await send(privateChat,{calls:[{agent_id:'missing'}]})).status>=400,true);
 assert.equal((await req('/api/files/'+id,b)).status,404);
 assert.equal((await send(privateChat,{attachment_keys:[]})).status,403);
 const client_id=crypto.randomUUID(),msg=await send(privateChat,{client_id});assert.equal(msg.status,201,JSON.stringify(msg.data));
 assert.equal((await send(privateChat,{client_id})).data.message_id,msg.data.message_id);
 assert.equal((await req('/api/files/'+id+'/content',b)).data,'附件正文');assert.equal((await req('/api/files/'+id,c)).status,404);
 const meta=JSON.parse(app.db.sqlite.prepare('select metadata from messages where id=?').get(msg.data.message_id).metadata);assert.deepEqual(meta.files,[{id,name:'报告.txt'}]);
 const grouped=await upload(other,crypto.randomUUID());assert.equal(grouped.status,201);
 const empty=await req('/api/conversations/'+privateChat+'/messages',a,{client_id:crypto.randomUUID(),text:'',file_ids:[]});assert.equal(empty.status,400);
});
