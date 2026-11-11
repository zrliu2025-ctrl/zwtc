import {indexWebFiles} from './web-files.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {SqliteDatabase,migrate} from './sqlite.mjs';
import {localFileStore} from './file-store.mjs';
import {localAuth} from './auth.mjs';
import {createPlatform} from '../core/platform.mjs';
import {ApiError,json} from '../core/util.mjs';
import {referenceAgents,installReferenceAgents} from '../extensions/reference-agents.mjs';
import {embeddedRuntime} from '../runtime/embedded.mjs';
function writeResponseHead(res,response){const headers=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie();if(cookies.length)headers['set-cookie']=cookies;res.writeHead(response.status,headers);}
export async function startServer({port=Number(process.env.PORT||4317),host=process.env.HOST||'127.0.0.1',databasePath=process.env.DATABASE_PATH||'.data/zhiwu.sqlite',references=true,leaseMs=30000,oauthOptions={},fileDirectory}={}){
 const db=new SqliteDatabase(databasePath);await migrate(db);const auth=localAuth(db,oauthOptions);const platform=createPlatform({db,fileStore:localFileStore(fileDirectory||(databasePath===':memory:'?path.join('/tmp','zhiwu-files-'+crypto.randomUUID()):path.join(path.dirname(databasePath),'files'))),authenticateUser:auth.user,authMode:'local',onWorkspaceReady:references?installReferenceAgents:async()=>{},leaseMs});auth.attach(platform.services);const runtime=embeddedRuntime(platform.services,references?referenceAgents:[]);let pumping;const pump=()=>pumping||(pumping=(async()=>{await platform.services.officePump();await runtime.pump();})().finally(()=>pumping=null));const web=fileURLToPath(new URL('../web/',import.meta.url));const webFiles=indexWebFiles(web);
 const server=http.createServer(async(req,res)=>{const address=req.headers.host||`127.0.0.1:${port}`;let stream;try{const allowed=process.env.APP_ORIGIN?new Set([new URL(process.env.APP_ORIGIN).host]):new Set([`127.0.0.1:${server.address().port}`,`localhost:${server.address().port}`]);if(!allowed.has(address)){res.writeHead(400);res.end('Invalid Host');return;}const abort=new AbortController();res.on('close',()=>abort.abort());const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>(String(req.headers['content-type']||'').startsWith('multipart/form-data')?9*1024*1024:128*1024))throw new ApiError(413,'BODY_TOO_LARGE','请求内容过大');chunks.push(chunk);}const request=new Request(`${process.env.APP_ORIGIN?new URL(process.env.APP_ORIGIN).origin:'http://'+address}${req.url}`,{method:req.method,headers:req.headers,signal:abort.signal,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let response;
  if(new URL(request.url).pathname.startsWith('/api/')){response=await auth.handle(request,req.socket.remoteAddress||'local')||await platform.fetch(request);pump().catch(e=>console.error('Runtime:',e.message));}else{const target=new URL(request.url).pathname;const asset=webFiles.get(target);response=asset?new Response(fs.readFileSync(asset.file),{headers:{'Content-Type':asset.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}}):new Response('Not found',{status:404});}
  writeResponseHead(res,response);if(response.body){stream=Readable.fromWeb(response.body);stream.on('error',()=>res.destroy());res.on('close',()=>stream?.destroy());stream.pipe(res);}else res.end();
 }catch(e){if(res.headersSent){res.destroy();return;}const response=e instanceof ApiError?json({error:{code:e.code,message:e.message,details:e.details}},e.status):json({error:{code:'INTERNAL_ERROR',message:'服务暂时不可用'}},500);if(!(e instanceof ApiError))console.error(e);writeResponseHead(res,response);res.end(await response.text());}});
 await new Promise(resolve=>server.listen(port,host,resolve));const interval=setInterval(()=>pump().catch(e=>console.error(e.message)),700);interval.unref();return {server,db,platform,url:`http://${host}:${server.address().port}`,async close(){clearInterval(interval);await pumping;await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});db.close();}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const app=await startServer();console.log(`智物协作框架已启动: ${app.url}\nSQLite: ${path.resolve(process.env.DATABASE_PATH||'.data/zhiwu.sqlite')}\n首次使用请在网页创建账号。`);const stop=async()=>{await app.close();process.exit(0);};process.once('SIGINT',stop);process.once('SIGTERM',stop);}
