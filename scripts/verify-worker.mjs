// Exercise the built Worker against a temporary D1-compatible SQLite adapter.
// Identity headers here are injected by this local test harness, never sent to a hosted Site.
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';
const db=new SqliteDatabase(':memory:');await migrate(db);
const env={DB:db},pending=[];
const context={waitUntil(p){pending.push(p);}};
async function request(path,options={}){const response=await worker.fetch(new Request('https://local-worker.test'+path,options),env,context);await Promise.all(pending.splice(0));return response;}
try {
 assert.equal((await request('/')).status,200);
 const logo=await request('/brand/zhiwu-mark.png');assert.equal(logo.headers.get('Content-Type'),'image/png');const bytes=new Uint8Array(await logo.arrayBuffer());assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal((await request('/app.js')).headers.get('Content-Type'),'text/javascript;charset=utf-8');
 assert.equal((await request('/api/bootstrap')).status,401);
 const headers={'oai-authenticated-user-id':'local-test-owner','oai-authenticated-user-full-name':'Worker test owner','x-zhiwu-client':'web','Content-Type':'application/json'};
 const bootstrap=await request('/api/bootstrap',{headers});assert.equal(bootstrap.status,200);const state=await bootstrap.json();assert.equal(state.auth_mode,'sites');assert.equal(state.agents.length,2);
 const managedUnavailable=await request('/api/agents/test-model',{method:'POST',headers,body:'{}'});
 assert.equal(managedUnavailable.status,503);assert.equal((await managedUnavailable.json()).error.code,'MANAGED_LLM_UNAVAILABLE');
 const agent=state.agents.find(a=>a.manifest.capabilities[0].id==='text.statistics');
 const sent=await request(`/api/conversations/${state.conversations[0].id}/messages`,{method:'POST',headers,body:JSON.stringify({text:'@文字统计助手 hello',client_id:'worker-smoke',calls:[{agent_id:agent.id,input:{text:'hello'}}]})});assert.equal(sent.status,201);
 const final=await (await request('/api/bootstrap',{headers})).json();assert.equal(final.tasks[0].status,'completed');assert.equal(final.tasks[0].output.characters,5);
 console.log('Built Worker verified: assets, identity boundary, D1-compatible persistence and real task result.');
} finally {await Promise.all(pending);db.close();}
