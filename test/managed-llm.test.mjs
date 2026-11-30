import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../server/node.mjs';
import {normalizeManifest} from '../core/contracts.mjs';
import {newLlmDraft,applyPreset,presets,buildManagedLlmPayload,sealCredentials} from '../web/agent-llm-form.js';
import {encryptSecret,decryptSecret,masterKey,transportKeys} from '../extensions/managed-llm/crypto.mjs';
import {validateModelUrl} from '../extensions/managed-llm/provider.mjs';

test('简单和详细定位生成合法清单，密钥仅进入加密信封',async()=>{
 for(const mode of ['simple','advanced'])for(const preset of Object.keys(presets)){
  const d=newLlmDraft();d.name='模型助手';d.persona_config.mode=mode;applyPreset(d,preset);
  d.api_key='synthetic-only-secret';d.headers=[{key:'X-Actor',value:'synthetic-header'}];
  const {manifest,llm_config}=buildManagedLlmPayload(d);normalizeManifest(manifest);
  assert.equal(manifest.capabilities[0].effect,d.write?'artifact_write':'read');
  assert.equal(manifest.capabilities[0].data_tools.includes('conversation.read'),d.history);
  assert.ok(!JSON.stringify(manifest).includes(d.api_key));
 }
 const keys=transportKeys(),c={model_name:'test',api_key:'fixture-value',custom_headers:{'X-Test':'fixture-header'}};
 const sealed=await sealCredentials(c,async()=>({jwk:keys.jwk}));assert.ok(!JSON.stringify(sealed).includes('fixture'));
 assert.deepEqual(keys.open(sealed.secret_box),{api_key:c.api_key,custom_headers:c.custom_headers});
});
test('主密钥持久化，随机 IV、认证标签与地址策略',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'zw-managed-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'db.sqlite'),key=masterKey(path,'');
 assert.deepEqual(masterKey(path,''),key);assert.equal((await stat(join(dir,'.model-secret.key'))).mode&0o777,0o600);
 const ciphertext=encryptSecret('fixture',key);assert.notEqual(ciphertext,encryptSecret('fixture',key));assert.equal(decryptSecret(ciphertext,key),'fixture');assert.throws(()=>decryptSecret(ciphertext,Buffer.alloc(32)));
 for(const url of ['file:///test','http://u:p@localhost','http://169.254.169.254','http://169.254.170.2','http://metadata.google.internal','http://[fd00:ec2::254]','http://[fe80::beef]'])assert.throws(()=>validateModelUrl(url,'intranet'),{code:'MODEL_URL_DENIED'});
 for(const host of ['127.0.0.1','[::1]','192.168.0.2','10.2.0.3','172.16.5.1','localhost'])assert.ok(validateModelUrl('http://'+host+'/v1','intranet'));
});
test('双账号注册、模型验证、权限与托管群聊执行',async t=>{
 let behavior='ok',requests=[],aborted=false;
 const upstream=http.createServer(async(req,res)=>{
  let bytes='';for await(const c of req)bytes+=c;
  const body=bytes?JSON.parse(bytes):null;
  requests.push({path:req.url,auth:req.headers.authorization,header:req.headers['x-test'],body});
  if(behavior==='stall'){res.on('close',()=>aborted=true);return;}
  if(behavior!=='ok'){res.writeHead(Number(behavior),{location:'/do-not-follow'});res.end();return;}
  const answer='来自模型的实际回传。';
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url.endsWith('/models')?{data:[{id:'fixture-model'}]}:req.url.endsWith('/responses')?{output:[{type:'message',content:[{type:'output_text',text:answer}]}]}:{choices:[{message:{content:answer}}]}));
 });
 await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));
 t.after(()=>{upstream.closeAllConnections();return new Promise(resolve=>upstream.close(resolve));});
 const app=await startServer({port:0,databasePath:':memory:',references:false,managedOptions:{probeTimeout:500}});t.after(()=>app.close());
 async function request(url,data,cookie='',client=true){
  const res=await fetch(app.url+url,{method:data===undefined?'GET':'POST',headers:{cookie,'Content-Type':'application/json',...(client?{'x-zhiwu-client':'web'}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
 }
 async function account(name){const r=await request('/api/auth/register',{email:name+'@example.test',password:'Temporary-account-2026!',name});assert.equal(r.status,200);return r.cookie;}
 const owner=await account('owner'),other=await account('other');
 async function api(url,data,cookie=owner){const r=await request(url,data,cookie);assert.ok(r.status<300,JSON.stringify(r.data));return r.data;}
 const boot=await api('/api/bootstrap'),wid=boot.workspace.id,cid=boot.conversations[0].id;
 const invite=await api('/api/invitations',{workspace_id:wid});await api('/api/workspaces/join',{code:invite.code},other);
 const ghost=await api('/api/conversations',{workspace_id:wid,name:'独立讨论',members:[]});
 const draft={...newLlmDraft(),name:'大模型同事',files:true,base_url:'http://127.0.0.1:'+upstream.address().port+'/v1',deployment:'intranet',model_name:'fixture-model',api_key:'test-secret-value',headers:[{key:'X-Test',value:'test-header-value'}]};
 draft.persona_config.prompts=['总结讨论'];
 const payload=buildManagedLlmPayload(draft),c=payload.llm_config;
 assert.equal((await request('/api/agents/test-model',c)).status,401);
 assert.equal((await request('/api/agents/test-model',c,owner,false)).status,403);
 assert.deepEqual((await api('/api/agents/list-models',c)).models,['fixture-model']);
 for(const protocol of ['chat_completions','responses']){
  assert.equal((await api('/api/agents/test-model',{...c,protocol})).ok,true);
  const last=requests.at(-1);assert.equal(last.auth,'Bearer '+draft.api_key);
  if(protocol==='responses'){assert.equal(last.body.store,false);assert.equal(last.body.max_output_tokens,16);}else assert.equal(last.body.max_tokens,16);
 }
 for(const [value,code] of [['401','AUTH'],['404','NOT_FOUND'],['429','RATE_LIMIT'],['302','REDIRECT'],['stall','TIMEOUT']]){
  behavior=value;const result=await api('/api/agents/test-model',c);assert.equal(result.ok,false);assert.equal(result.error_code,code);
 }
 behavior='ok';for(const base_url of ['http://169.254.169.254','file:///test','http://u:p@localhost'])assert.equal((await request('/api/agents/test-model',{...c,base_url},owner)).status,400);
 const registration={workspace_id:wid,scope:'groups',groups:[cid],...payload};
 assert.equal((await request('/api/agents',{...registration,groups:[ghost.id+'-invalid']},owner)).status>=400,true);
 assert.equal(app.db.sqlite.prepare('SELECT COUNT(*) n FROM agent_model_configs').get().n,0);
 const created=await api('/api/agents',registration);assert.deepEqual(Object.keys(created).sort(),['agent_id','runtime','workspace_id']);assert.equal(created.runtime,'managed_llm');
 const id=created.agent_id,path='/api/agents/'+id+'/model-config';
 const before=app.db.sqlite.prepare('SELECT * FROM agent_model_configs WHERE agent_id=?').get(id);
 assert.ok(before.api_key_enc&&!before.api_key_enc.includes(draft.api_key));assert.ok(!before.custom_headers_enc.includes('test-header-value'));assert.ok(before.last_verified_at);
 const config=await api(path);assert.equal(config.api_key_hint,'****alue');assert.equal(config.has_api_key,true);
 assert.equal((await request(path,undefined,other)).status,403);assert.equal((await request(path,{model_name:'altered'},other)).status,403);
 assert.equal((await request('/api/agents/test-model',{agent_id:id},other)).status,403);
 const publicState=JSON.stringify(await api('/api/bootstrap?workspace_id='+wid,undefined,other));
 for(const hidden of [draft.api_key,'test-header-value',draft.base_url,'persona_config','api_key_enc'])assert.ok(!publicState.includes(hidden));
 assert.equal((await api(path,{api_key:'',runtime_config:{...config.runtime_config,temperature:.65}})).version,'1.0.0');
 assert.equal(app.db.sqlite.prepare('SELECT api_key_enc FROM agent_model_configs WHERE agent_id=?').get(id).api_key_enc,before.api_key_enc);
 assert.equal((await request(path,{updated_at:config.updated_at,model_name:'stale'},owner)).status,409);
 assert.equal((await request(path,{base_url:'http://127.0.0.1:5/v1'},owner)).status,400);
 assert.equal((await request(path,{runtime_config:{max_tokens:99999}},owner)).status,400);
 const revised=buildManagedLlmPayload({...draft,history:false});assert.equal((await api(path,{manifest:revised.manifest})).version,'1.0.1');
 assert.equal((await api(path,{manifest:{...payload.manifest,version:'1.0.1'}})).version,'1.0.2');
 await api('/api/conversations/'+cid+'/members',{members:[id]});
 const examplesURL='/api/agents/'+id+'/model-examples?conversation_id=';
 assert.deepEqual(await api(examplesURL+cid,undefined,other),{examples:['总结讨论']});assert.equal((await request(examplesURL+ghost.id,undefined,other)).status,404);
 const send=(chat,text,calls=[],user=owner)=>api('/api/conversations/'+chat+'/messages',{client_id:crypto.randomUUID(),text,calls},user);
 await send(ghost.id,'绝密旁群标记');await send(cid,'季度复盘 蓝色笔记 密码:example-hidden');
 const call=text=>[{agent_id:id,input:{text}}];
 assert.equal((await request('/api/conversations/'+ghost.id+'/messages',{client_id:crypto.randomUUID(),text:'访问',calls:call('访问')},other)).status,404);
 async function waitFor(fn){const until=Date.now()+10000;while(Date.now()<until){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,35));}assert.fail('等待任务状态超时');}
 const get=async(task,state)=>waitFor(async()=>{const v=await api('/api/tasks/'+task);return v.status===state?v:false;});
 const restricted=await api('/api/conversations',{workspace_id:wid,name:'其他群聊',members:[]},other);
 assert.equal((await request('/api/conversations/'+restricted.id+'/members',{members:[id]},other)).status,403);
 async function upload(name,content,scope){
  const form=new FormData();form.append('file',new Blob([content],{type:'text/plain'}),name);form.append('metadata',JSON.stringify({workspace_id:wid,scope,groups:scope==='groups'?[cid]:[]}));
  const result=await fetch(app.url+'/api/files',{method:'POST',headers:{cookie:owner,'x-zhiwu-client':'web'},body:form});assert.equal(result.status,201);
 }
 await upload('公开资料.txt','本群文件的测试内容','groups');await upload('私人笔记.txt','其他成员私人文件的内容','private');
 const ask='阅读公开资料.txt 和私人笔记.txt，生成文档，并创建工作单';const sent=await send(cid,'@大模型同事 '+ask,call(ask),other);
 const done=await get(sent.task_ids[0],'completed');assert.ok(done.output.message.includes('来自模型的实际回传'));assert.equal(done.output.artifacts.length,1);assert.equal(done.output.work_items.length,1);
 const last=requests.at(-1);assert.equal(last.body.temperature,.65);assert.equal(last.header,'test-header-value');
 assert.ok(last.body.messages[1].content.includes('蓝色笔记'));assert.ok(!/绝密旁群标记|example-hidden|其他成员私人文件的内容/.test(last.body.messages[1].content));assert.ok(last.body.messages[1].content.includes('本群文件的测试内容'));
 const state=await api('/api/bootstrap?workspace_id='+wid,undefined,other);assert.ok(state.conversations.find(c=>c.id===cid).messages.some(m=>m.sender_id===id&&m.text.includes('来自模型')));
 behavior='429';const bad=await send(cid,'限流',call('限流'));assert.match((await get(bad.task_ids[0],'failed')).error,/限流/);
 behavior='stall';aborted=false;const slow=await send(cid,'取消调用',call('取消调用'));await waitFor(()=>requests.at(-1).body?.messages?.[1].content.includes('取消调用'));
 await api('/api/tasks/'+slow.task_ids[0]+'/control',{action:'cancel'});await get(slow.task_ids[0],'canceled');await waitFor(()=>aborted);
});
