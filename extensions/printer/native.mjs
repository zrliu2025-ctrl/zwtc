import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isIP} from 'node:net';

export class PrinterError extends Error {
 constructor(code,message){super(message);this.code=code;}
}
export function localPrinterUri(value){
 let url;try{url=new URL(value);}catch{throw new PrinterError('PRINTER_URI_INVALID','打印机地址需为 ipp:// 或 ipps:// 地址');}
 if(!['ipp:','ipps:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new PrinterError('PRINTER_URI_INVALID','打印机地址只能包含 IPP/IPPS 主机、端口和路径');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 const private4=/^(10\.|192\.168\.|127\.|169\.254\.)/.test(host)||/^172\.(1[6-9]|2\d|3[01])\./.test(host);
 if(!(isIP(host)===4&&private4)&&!(isIP(host)===6&&/^(::1$|f[cd]|fe80:)/i.test(host))&&host!=='localhost'&&!host.endsWith('.local'))throw new PrinterError('PRINTER_HOST_NOT_LOCAL','当前打印机适配器只连接局域网 IP、localhost 或 .local 主机');
 return url.href;
}
export function runCommand(command,args,{timeout=10000,signal,input,maxBuffer=1024*1024}={}){
 return new Promise((resolve,reject)=>{
  const child=execFile(command,args,{timeout,signal,maxBuffer,encoding:'utf8',env:{...process.env,LANG:'C',LC_ALL:'C'}},(error,stdout,stderr)=>{
   if(error?.name==='AbortError'){reject(new PrinterError('CANCELED','操作已取消'));return;}
   if(error?.code==='ENOENT'){reject(new PrinterError('PRINT_TOOL_MISSING','本机缺少 CUPS 打印工具'));return;}
   if(error?.code==='EPERM'||error?.code==='EACCES'){reject(new PrinterError('LOCAL_PERMISSION_REQUIRED','当前进程没有访问系统打印服务或局域网的权限'));return;}
   if(error?.killed){reject(new PrinterError('PRINTER_TIMEOUT','打印机查询超时'));return;}
   resolve({code:typeof error?.code==='number'?error.code:error?1:0,stdout:String(stdout||''),stderr:String(stderr||'')});
  });
  child.stdin?.on('error',()=>{});child.stdin?.end(input);
 });
}
export function parseQueues(text){
 const out=[];
 for(const line of String(text).split(/\r?\n/)){
  const uri=line.match(/(?:ipps?|dnssd|socket|lpd):\/\/\S+/)?.[0];if(!uri)continue;
  const name=line.match(/^device for ([^:]+):/)?.[1]||line.match(/^([^\s]+)\s+的设备/)?.[1]||line.slice(0,line.indexOf(':')).trim();
  if(name)out.push({name,uri});
 }
 return out;
}
export function normalizeAttributes(report){
 const test=report?.Tests?.[0];
 if(!test)throw new PrinterError('IPP_RESPONSE_INVALID','打印机没有返回可解析的 IPP 状态');
 if(!String(test.StatusCode||'').startsWith('successful-')){
  const code=/not-authorized|forbidden|authentication/.test(test.StatusCode||'')?'PRINTER_AUTH_REQUIRED':/not-found/.test(test.StatusCode||'')?'IPP_PATH_NOT_FOUND':'IPP_QUERY_FAILED';
  throw new PrinterError(code,code==='PRINTER_AUTH_REQUIRED'?'打印机要求身份验证，需由管理员提供访问方式':code==='IPP_PATH_NOT_FOUND'?'设备可响应，但 IPP 路径不存在':'尚未取得打印机的有效 IPP 状态');
 }
 const attrs=Object.assign({},...(test.ResponseAttributes||[]));
 if(attrs['printer-state']===undefined)throw new PrinterError('IPP_RESPONSE_INVALID','设备未返回打印机状态，不能确认可用');
 const values=x=>x===undefined?[]:Array.isArray(x)?x:[x],reasons=values(attrs['printer-state-reasons']).slice(0,24).map(x=>String(x).slice(0,160)),stateNumber=Number(attrs['printer-state']),state=({3:'idle',4:'processing',5:'stopped'})[stateNumber]||'unknown';
 const names=values(attrs['marker-names']),levels=values(attrs['marker-levels']),colors=values(attrs['marker-colors']),types=values(attrs['marker-types']),low=values(attrs['marker-low-levels']),high=values(attrs['marker-high-levels']);
 const supplies=Array.from({length:Math.min(32,Math.max(names.length,levels.length))},(_,i)=>{
  const level=typeof levels[i]==='number'&&levels[i]>=0&&levels[i]<=100?levels[i]:null;
  return {name:String(names[i]||`耗材 ${i+1}`).slice(0,100),percent:level,color:colors[i]||null,type:types[i]||null,low:typeof low[i]==='number'?low[i]:null,high:typeof high[i]==='number'?high[i]:null};
 });
 const accepting=typeof attrs['printer-is-accepting-jobs']==='boolean'?attrs['printer-is-accepting-jobs']:null;
 const needsAttention=reasons.some(r=>/media-empty|media-jam|toner-empty|marker-supply-empty|door-open|cover-open|paused|offline|shutdown/.test(r))||supplies.some(s=>s.percent===0||s.percent!==null&&s.low!==null&&s.percent<=s.low);
 const bounded=x=>values(x).slice(0,64).map(v=>typeof v==='string'?v.slice(0,256):v);
 const status=state==='stopped'||needsAttention||accepting===false?'maintenance':state==='processing'?'busy':state==='idle'?'available':'unknown';
 return {reachable:true,model:String(attrs['printer-make-and-model']||'未知型号').slice(0,160),name:String(attrs['printer-name']||'').slice(0,100),state,status,acceptingJobs:accepting,queuedJobs:Number.isSafeInteger(attrs['queued-job-count'])?attrs['queued-job-count']:null,reasons,supplies,suppliesReported:supplies.length>0,capabilities:{formats:bounded(attrs['document-format-supported']),paper:bounded(attrs['media-supported']),loadedPaper:bounded(attrs['media-ready']),sides:bounded(attrs['sides-supported']),color:bounded(attrs['print-color-mode-supported'])}};
}
export function createPrinterAdapter({run=runCommand}={}){
 async function localStatus(signal){
  try{const [scheduler,devices]=await Promise.all([run('/usr/bin/lpstat',['-r'],{signal}),run('/usr/bin/lpstat',['-v'],{signal})]);const running=/scheduler is running|调度程序正在运行/i.test(scheduler.stdout)&&!/not running|没有运行/i.test(scheduler.stdout);return {schedulerRunning:running,queues:parseQueues(devices.stdout),error:running?null:'PRINT_SCHEDULER_UNAVAILABLE'};}
  catch(e){return {schedulerRunning:false,queues:[],error:e.code||'LOCAL_PRINT_STATUS_FAILED'};}
 }
 async function discover(signal,seconds=6){
  const result=await run('/usr/bin/ippfind',['-T',String(Math.max(2,Math.min(12,seconds))),'_ipp._tcp','_ipps._tcp','--print'],{signal,timeout:Math.max(2,Math.min(12,seconds))*1000+4000});
  const uris=[];for(const line of result.stdout.split(/\r?\n/)){try{const uri=localPrinterUri(line.trim());if(!uris.includes(uri))uris.push(uri);}catch{}}
  return {candidates:uris.slice(0,12).map(uri=>({uri,source:'bonjour'})),truncated:uris.length>12,method:'Bonjour / IPP',error:result.code>1?'DISCOVERY_FAILED':null};
 }
 async function query(uri,signal){
  uri=localPrinterUri(uri);const r=await run('/usr/bin/ipptool',['-X','-T','7','-V','1.1',uri,fileURLToPath(new URL('./status.test',import.meta.url))],{signal,timeout:10000});
  const start=r.stdout.indexOf('<?xml');if(start<0){const detail=r.stderr+r.stdout;throw new PrinterError(/timed out|timeout/i.test(detail)?'PRINTER_TIMEOUT':/certificate|TLS|SSL/i.test(detail)?'PRINTER_TLS_ERROR':'PRINTER_UNREACHABLE',/certificate|TLS|SSL/i.test(detail)?'打印机 TLS 证书未通过验证，未绕过验证':'尚未连通打印机的 IPP 服务');}
  const parseOptions={signal,input:r.stdout.slice(start),timeout:3000};
  const parsed=process.platform==='linux'
   ?await run('/usr/bin/python3',['-I','-c','import json, plistlib, sys; print(json.dumps(plistlib.loads(sys.stdin.buffer.read()), default=str))'],parseOptions)
   :await run('/usr/bin/plutil',['-convert','json','-o','-','--','-'],parseOptions);
  if(parsed.code)throw new PrinterError('IPP_RESPONSE_INVALID','打印机返回的状态数据无法解析');
  let doc;try{doc=JSON.parse(parsed.stdout);}catch{throw new PrinterError('IPP_RESPONSE_INVALID','打印机返回的状态数据不是有效 JSON');}
  return {...normalizeAttributes(doc),checkedAt:new Date().toISOString(),uri};
 }
 return {localStatus,discover,query};
}
