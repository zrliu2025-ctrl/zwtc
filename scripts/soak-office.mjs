import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import assert from 'node:assert/strict';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
const duration=Number(process.env.SOAK_MINUTES||30)*60000,dir=await mkdtemp(join(tmpdir(),'zhiwu-soak-')),databasePath=join(dir,'test.sqlite');
let app=await startServer({port:0,databasePath,references:false}),workers=[],controller,errors=[],sent=0,completed=0,sseConnections=0,restarted=false,restartAt=0,active=[];
function recordError(error,source){errors.push({message:error.message,status:error.status||null,source,elapsed_ms:Date.now()-start,during_restart:restartAt>0&&Date.now()-restartAt<30000});}
const start=Date.now(),report={workers:20,duration_requested_ms:duration,started_at:new Date(start).toISOString()};
async function api(route,data,cookie){const r=await fetch(app.url+route,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json','x-zhiwu-client':'web',...(cookie?{cookie}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return {v,cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function connectSSE(cookie,wid,signal){while(!signal.aborted){try{const r=await fetch(app.url+'/api/events?workspace_id='+wid,{headers:{cookie},signal});assert.equal(r.status,200);sseConnections++;for await(const chunk of r.body){if(signal.aborted)break;}}catch(e){if(!signal.aborted)recordError(e,'SSE');}if(!signal.aborted)await new Promise(r=>setTimeout(r,100));}}
try{
 const alice=await api('/api/auth/register',{name:'持续测试 A',email:'soak-a@example.test',password:'local-soak-2026!'}),bob=await api('/api/auth/register',{name:'持续测试 B',email:'soak-b@example.test',password:'local-soak-2026!'}),wid=alice.v.workspace_id,state=(await api('/api/bootstrap',undefined,alice.cookie)).v,cid=state.conversations[0].id;
 const invite=await api('/api/invitations',{workspace_id:wid},alice.cookie);await api('/api/workspaces/join',{code:invite.v.code},bob.cookie);
 for(let i=0;i<20;i++){const a=await api('/api/agents',{workspace_id:wid,scope:'team',manifest:{schema_version:'1.0',agent_key:'soak.worker.'+i,name:'持续测试 '+i,version:'1.0.0',capabilities:[{id:'compute',name:'确定性计算',effect:'read',input_schema:{type:'object',properties:{n:{type:'integer'}},required:['n']},output_schema:{type:'object',properties:{value:{type:'integer'}},required:['value']}}]}},alice.cookie);workers.push(a.v);}
 await api('/api/conversations/'+cid+'/members',{members:workers.map(a=>a.agent_id)},alice.cookie);
 function runWorkers(){controller=new AbortController();active=workers.map(a=>new AgentClient({platformUrl:app.url,agentToken:a.token}).run({signal:controller.signal,pollIntervalMs:400,handlers:{compute:async({n},ctx)=>{await ctx.progress({percent:50,message:'计算中'});completed++;return {value:n*n};}},onError:e=>recordError(e,'SDK')}));active.push(connectSSE(bob.cookie,wid,controller.signal));}
 runWorkers();let cycle=0;
 while(Date.now()-start<duration){for(let i=0;i<20;i++){const n=cycle*20+i,d={client_id:'soak-'+n,text:'计算 '+n,calls:[{agent_id:workers[i].agent_id,capability_id:'compute',input:{n}}]};await api('/api/conversations/'+cid+'/messages',d,cycle%2?alice.cookie:bob.cookie);if(cycle%4===0)await api('/api/conversations/'+cid+'/messages',d,cycle%2?alice.cookie:bob.cookie);sent++;}
  if(!restarted&&Date.now()-start>duration/2){restartAt=Date.now();controller.abort();await Promise.allSettled(active);const port=Number(new URL(app.url).port);await app.close();app=await startServer({port,databasePath,references:false});restarted=true;runWorkers();}
  if(cycle%4===0){const r=(await api('/api/tasks?workspace_id='+wid+'&limit=1',undefined,alice.cookie)).v;console.log(JSON.stringify({elapsed_seconds:Math.round((Date.now()-start)/1000),sent,executed:completed,stored:r.total,restarted,errors:errors.length}));}
  cycle++;await new Promise(r=>setTimeout(r,Math.min(15000,Math.max(1,duration-(Date.now()-start)))));
 }
 const deadline=Date.now()+20000;while(Date.now()<deadline){const count=app.db.sqlite.prepare("SELECT COUNT(*) n FROM tasks WHERE status!='completed'").get().n;if(!count)break;await new Promise(r=>setTimeout(r,200));}
 const counts=app.db.sqlite.prepare('SELECT status,COUNT(*) count FROM tasks GROUP BY status').all(),duplicates=app.db.sqlite.prepare('SELECT COUNT(*) n FROM (SELECT conversation_id,sender_id,client_id,COUNT(*) n FROM messages WHERE client_id IS NOT NULL GROUP BY conversation_id,sender_id,client_id HAVING n>1)').get().n;
 assert.equal(counts.length,1,JSON.stringify(counts));assert.equal(counts[0].status,'completed');assert.equal(counts[0].count,sent);assert.equal(duplicates,0);assert.equal(completed,sent);assert.equal(restarted,true);const unexpected=errors.filter(e=>!e.during_restart||e.status||!/(fetch failed|terminated|socket|ECONNRESET)/i.test(e.message));assert.equal(unexpected.length,0,JSON.stringify(unexpected));
 Object.assign(report,{passed:true,sent,executed:completed,counts,duplicate_messages:duplicates,restarted,sse_connections:sseConnections,transport_errors:errors,unrecovered_errors:0,elapsed_ms:Date.now()-start,rss_mb:Math.round(process.memoryUsage().rss/1024/1024)});
}catch(e){Object.assign(report,{passed:false,error:e.stack,errors,elapsed_ms:Date.now()-start});process.exitCode=1;}
finally{Object.assign(report,{sent,executed:completed,restarted,sse_connections:sseConnections,transport_errors:errors,final_counts:app.db.sqlite.prepare('SELECT status,COUNT(*) count FROM tasks GROUP BY status').all()});controller?.abort();await Promise.allSettled(active);await app.close();await mkdir(dirname(process.env.SOAK_REPORT||'qa/soak-office.json'),{recursive:true});await writeFile(process.env.SOAK_REPORT||'qa/soak-office.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));await rm(dir,{recursive:true,force:true});}
