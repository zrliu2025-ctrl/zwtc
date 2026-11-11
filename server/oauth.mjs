import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {createRemoteJWKSet,customFetch,importPKCS8,jwtVerify,SignJWT} from 'jose';
import {fail,hash,json,now,rows,run,token,requireWrite} from '../core/util.mjs';

const catalog=[
 {id:'wechat',label:'微信',authorization:'https://open.weixin.qq.com/connect/qrconnect'},
 {id:'google',label:'Google',authorization:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',jwks:'https://www.googleapis.com/oauth2/v3/certs',issuer:['https://accounts.google.com','accounts.google.com']},
 {id:'apple',label:'Apple',authorization:'https://appleid.apple.com/auth/authorize',token:'https://appleid.apple.com/auth/token',jwks:'https://appleid.apple.com/auth/keys',issuer:'https://appleid.apple.com'}
];
const cookieName=provider=>'zw_oauth_'+provider;
const cookiePath='/api/auth/oauth';
const readCookie=(request,name)=>request.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const loopback=hostname=>['localhost','127.0.0.1','[::1]'].includes(hostname);
const cleanName=(value,fallback)=>typeof value==='string'&&value.trim()?value.trim().slice(0,50):fallback;
const failureResponse=(provider,reason,origin,clearCookie)=>new Response(null,{status:303,headers:{Location:origin+'/?auth_error='+reason+'&auth_provider='+provider,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':clearCookie}});

export function oauthOptionsFromEnv(env=process.env){
 return {publicUrl:env.AUTH_PUBLIC_URL||env.APP_ORIGIN||'',credentials:{
  google:{clientId:env.GOOGLE_CLIENT_ID,clientSecret:env.GOOGLE_CLIENT_SECRET},
  wechat:{clientId:env.WECHAT_APP_ID,clientSecret:env.WECHAT_APP_SECRET},
  apple:{clientId:env.APPLE_CLIENT_ID,clientSecret:env.APPLE_CLIENT_SECRET,teamId:env.APPLE_TEAM_ID,keyId:env.APPLE_KEY_ID,privateKey:env.APPLE_PRIVATE_KEY?.replaceAll('\\n','\n')}
 }};
}

// Provider-specific protocol details stay outside the platform core.
export function socialAuth({db,services,createSession,limit,options=oauthOptionsFromEnv(),fetchImpl=fetch}){
 const resolvers=new Map();
 function originFor(request){
  const url=new URL(options.publicUrl||request.url);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)fail(500,'OAUTH_CONFIGURATION','快捷登录服务配置不正确');
  return url.origin;
 }
 function providerState(provider,request){
  const credentials=options.credentials?.[provider.id]||{},origin=originFor(request),url=new URL(origin);
  const complete=!!credentials.clientId&&!!(credentials.clientSecret||(provider.id==='apple'&&credentials.teamId&&credentials.keyId&&credentials.privateKey));
  const validOrigin=url.protocol==='https:'&&!loopback(url.hostname)&&!isIP(url.hostname.replace(/^\[|\]$/g,''))||provider.id==='google'&&url.protocol==='http:'&&loopback(url.hostname);
  return {...provider,credentials,origin,enabled:complete&&validOrigin,status:!complete?'not_configured':!validOrigin?'domain_required':'ready'};
 }
 function providers(request){return catalog.map(provider=>{const state=providerState(provider,request);return {id:state.id,label:state.label,enabled:state.enabled,status:state.status};});}
 function flowCookie(provider,binder,origin,maxAge=600){
  const secure=new URL(origin).protocol==='https:';
  return `${cookieName(provider)}=${binder}; HttpOnly; Path=${cookiePath}; Max-Age=${maxAge}; SameSite=${provider==='apple'?'None':'Lax'}${secure?'; Secure':''}`;
 }
 async function responseJson(url,options={}){
  const response=await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error('Provider request failed');
  const body=await response.text();if(body.length>100000)throw new Error('Provider response too large');
  const value=JSON.parse(body);if(!value||typeof value!=='object'||Array.isArray(value)||value.error||value.errcode)throw new Error('Provider rejected request');
  return value;
 }
 async function appleSecret(credentials){
  if(credentials.clientSecret)return credentials.clientSecret;
  const key=await importPKCS8(credentials.privateKey,'ES256');
  return new SignJWT({}).setProtectedHeader({alg:'ES256',kid:credentials.keyId}).setIssuer(credentials.teamId).setSubject(credentials.clientId).setAudience('https://appleid.apple.com').setIssuedAt().setExpirationTime('5m').sign(key);
 }
 async function identity(provider,flow,code,params){
  const credentials=provider.credentials;
  if(provider.id==='wechat'){
   const url=new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
   url.search=new URLSearchParams({appid:credentials.clientId,secret:credentials.clientSecret,code,grant_type:'authorization_code'});
   const exchanged=await responseJson(url);
   if(typeof exchanged.openid!=='string'||!exchanged.openid||exchanged.openid.length>255||typeof exchanged.access_token!=='string')throw new Error('Invalid WeChat identity');
   const profileUrl=new URL('https://api.weixin.qq.com/sns/userinfo');profileUrl.search=new URLSearchParams({access_token:exchanged.access_token,openid:exchanged.openid,lang:'zh_CN'});
   const profile=await responseJson(profileUrl);if(profile.openid!==exchanged.openid)throw new Error('WeChat identity mismatch');
   return {subject:`wechat:${credentials.clientId}:${exchanged.openid}`,name:cleanName(profile.nickname,'微信用户')};
  }
  const form=new URLSearchParams({grant_type:'authorization_code',client_id:credentials.clientId,client_secret:provider.id==='apple'?await appleSecret(credentials):credentials.clientSecret,redirect_uri:flow.origin+`/api/auth/oauth/${provider.id}/callback`,code});
  if(provider.id==='google')form.set('code_verifier',flow.verifier);
  const result=await responseJson(provider.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});
  if(typeof result.id_token!=='string'||result.id_token.length>20000)throw new Error('Missing identity token');
  if(!resolvers.has(provider.id))resolvers.set(provider.id,createRemoteJWKSet(new URL(provider.jwks),{[customFetch]:fetchImpl,timeoutDuration:12000}));
  const {payload}=await jwtVerify(result.id_token,resolvers.get(provider.id),{algorithms:['RS256'],issuer:provider.issuer,audience:credentials.clientId,requiredClaims:['sub','exp','iat','nonce'],maxTokenAge:'1h',clockTolerance:5});
  if(payload.nonce!==flow.nonce||typeof payload.sub!=='string'||!payload.sub||payload.sub.length>255)throw new Error('Identity nonce mismatch');
  if(payload.azp&&payload.azp!==credentials.clientId)throw new Error('Identity presenter mismatch');
  if(provider.id==='google')return {subject:'google:'+payload.sub,name:cleanName(payload.name,'Google 用户')};
  let profile;try{profile=JSON.parse(params.get('user')||'{}');}catch{profile={};}
  const name=[profile?.name?.firstName,profile?.name?.lastName].filter(x=>typeof x==='string').join(' ');
  return {subject:`apple:${credentials.clientId}:${payload.sub}`,name:cleanName(name,'Apple 用户')};
 }
 async function start(provider,request,ip){
  requireWrite(request);
  if(!provider.enabled)fail(503,'OAUTH_NOT_AVAILABLE',`${provider.label} 快捷登录尚未开通，请先使用邮箱登录。`);
  if(new URL(request.url).origin!==provider.origin)fail(409,'OAUTH_ORIGIN_MISMATCH','请从已配置的登录地址发起授权。');
  await limit('oauth-'+await hash(ip),30,10*60000);
  const state=token('oauth'),binder=token('browser'),nonce=token('nonce'),verifier=token('pkce');
  await run(db,'DELETE FROM oauth_flows WHERE expires_at<=?',now());
  await run(db,'INSERT INTO oauth_flows(state_hash,provider,browser_hash,verifier,nonce,origin,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)',await hash(state),provider.id,await hash(binder),verifier,nonce,provider.origin,now()+600000,now());
  const url=new URL(provider.authorization),redirectUri=provider.origin+`/api/auth/oauth/${provider.id}/callback`;
  const parameters=provider.id==='wechat'?{appid:provider.credentials.clientId,redirect_uri:redirectUri,response_type:'code',scope:'snsapi_login',state}:{client_id:provider.credentials.clientId,redirect_uri:redirectUri,response_type:'code',scope:provider.id==='google'?'openid email profile':'name email',state,nonce};
  if(provider.id==='google'){parameters.code_challenge=createHash('sha256').update(verifier).digest('base64url');parameters.code_challenge_method='S256';parameters.prompt='select_account';}
  if(provider.id==='apple')parameters.response_mode='form_post';
  url.search=new URLSearchParams(parameters);if(provider.id==='wechat')url.hash='wechat_redirect';
  return json({authorization_url:url.href,provider:provider.id},200,{'Set-Cookie':flowCookie(provider.id,binder,provider.origin),'Referrer-Policy':'no-referrer'});
 }
 async function callback(provider,request){
  const clear=flowCookie(provider.id,'',provider.origin,0);
  const redirectError=reason=>failureResponse(provider.id,reason,provider.origin,clear);
  try{
   if(!provider.enabled)return redirectError('oauth_unavailable');
   if(new URL(request.url).origin!==provider.origin)return redirectError('oauth_failed');
   let params;
   if(request.method==='POST'){
    if(provider.id!=='apple'||!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return redirectError('oauth_failed');
    const raw=await request.text();if(raw.length>16000)return redirectError('oauth_failed');params=new URLSearchParams(raw);
   }else params=new URL(request.url).searchParams;
   const state=params.get('state'),binder=readCookie(request,cookieName(provider.id));
   if(!state||state.length>120||!binder||binder.length>120)return redirectError('oauth_expired');
   const flow=(await rows(db,'DELETE FROM oauth_flows WHERE state_hash=? AND provider=? AND browser_hash=? AND expires_at>? RETURNING *',await hash(state),provider.id,await hash(binder),now()))[0];
   if(!flow||flow.origin!==provider.origin)return redirectError('oauth_expired');
   if(params.has('error'))return redirectError('oauth_cancelled');
   const code=params.get('code');if(!code&&provider.id==='wechat')return redirectError('oauth_cancelled');if(!code||code.length>4096)return redirectError('oauth_failed');
   const account=await identity(provider,flow,code,params);
   // Provider subject is the identity; matching email addresses never link accounts.
   const principal=await services().externalIdentity('oauth:'+account.subject,account.name);
   const session=await createSession(principal,request),headers=new Headers({'Location':provider.origin+'/','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
   for(const value of session.headers.getSetCookie())headers.append('Set-Cookie',value);
   headers.append('Set-Cookie',clear);
   return new Response(null,{status:303,headers});
  }catch{return redirectError('oauth_failed');}
 }
 async function handle(request,ip='local'){
  const path=new URL(request.url).pathname;
  if(path==='/api/auth/providers'&&request.method==='GET')return json({providers:providers(request)});
  const match=path.match(/^\/api\/auth\/oauth\/([a-z]+)\/(start|callback)$/);if(!match)return null;
  const item=catalog.find(x=>x.id===match[1]);if(!item)fail(404,'OAUTH_PROVIDER_NOT_FOUND','不支持这个快捷登录方式');
  const provider=providerState(item,request);
  if(match[2]==='start'){if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请通过登录按钮发起授权');return start(provider,request,ip);}
  if(!['GET','POST'].includes(request.method))fail(405,'METHOD_NOT_ALLOWED','授权回调请求不正确');
  return callback(provider,request);
 }
 return {handle,providers};
}
