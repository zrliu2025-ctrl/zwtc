export class ApiError extends Error {constructor(status,code,message,details){super(message);this.status=status;this.code=code;this.details=details;}}
export const fail=(status,code,message,details)=>{throw new ApiError(status,code,message,details);};
export const id=prefix=>`${prefix}_${crypto.randomUUID().replaceAll('-','')}`;
export const now=()=>Date.now();
export function token(prefix='zw'){const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);return prefix+'_'+[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function hash(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export const parse=(value,fallback=null)=>{try{return JSON.parse(value);}catch{return fallback;}};
export function stable(value){if(Array.isArray(value))return '['+value.map(stable).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';return JSON.stringify(value);}
export function text(value,name,max=200,required=true){if(typeof value!=='string'||value.length>max||(required&&!value.trim()))fail(400,'INVALID_INPUT',`${name}格式不正确`);return value.trim();}
export function json(data,status=200,headers={}){return Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});}
export async function readBytes(request,max){const size=Number(request.headers.get('content-length')||0);if(size>max)fail(413,'BODY_TOO_LARGE','请求内容过大');const reader=request.body?.getReader(),chunks=[];let length=0;if(reader)try{while(true){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();fail(413,'BODY_TOO_LARGE','请求内容过大');}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;}
export async function body(request,max=128*1024){const value=parse(new TextDecoder().decode(await readBytes(request,max)));if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'INVALID_JSON','需要 JSON 对象');return value;}
export const statement=(db,sql,args=[])=>db.prepare(sql).bind(...args);
export async function rows(db,sql,...args){return (await statement(db,sql,args).all()).results;}
export async function one(db,sql,...args){return statement(db,sql,args).first();}
export async function run(db,sql,...args){return statement(db,sql,args).run();}
export function changeStatement(db,{workspaceId,conversationId=null,audienceUserId=null,type,entityId,key=id('chg')}){return statement(db,'INSERT OR IGNORE INTO changes(id,workspace_id,conversation_id,audience_user_id,type,entity_id,created_at) VALUES(?,?,?,?,?,?,?)',[key,workspaceId,conversationId,audienceUserId,type,entityId,now()]);}
export function requireWrite(request){const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)fail(403,'ORIGIN_DENIED','禁止跨来源写入');if(request.headers.get('x-zhiwu-client')!=='web')fail(403,'CLIENT_HEADER_REQUIRED','请使用平台客户端或明确的 API 请求');}

export function userTaskError(agentId,message){
 if(!message||!String(agentId).startsWith('pet_'))return message;
 return ['GPT6 当前限流，请稍后重试。','当前无法连接 GPT6 服务，请稍后重试。'].includes(message)?message:'小智暂时无法完成这次请求，可以重试。';
}
