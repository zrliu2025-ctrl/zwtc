import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {exportJWK,exportPKCS8,generateKeyPair,jwtVerify,SignJWT} from 'jose';
import {SqliteDatabase,migrate} from '../server/sqlite.mjs';
import {localAuth} from '../server/auth.mjs';
import {createPlatform} from '../core/platform.mjs';
import {startServer} from '../server/node.mjs';
import {ApiError} from '../core/util.mjs';

const rsa=await generateKeyPair('RS256'),wrongRsa=await generateKeyPair('RS256');
const jwk={...await exportJWK(rsa.publicKey),kid:'test-signing-key',alg:'RS256',use:'sig'};
const appleKey=await generateKeyPair('ES256',{extractable:true});
const applePem=await exportPKCS8(appleKey.privateKey);
const origin='https://auth.example.test';
const credentials={google:{clientId:'test-google-client',clientSecret:'test-google-secret'},wechat:{clientId:'wx-test-client',clientSecret:'test-wechat-secret'},apple:{clientId:'test.apple.service',teamId:'TEST_TEAM',keyId:'TEST_KEY',privateKey:applePem}};
const cookieFrom=response=>response.headers.getSetCookie().map(x=>x.split(';')[0]).find(x=>x.startsWith('zw_oauth_'));

async function fixture(t,{configured=true,publicUrl=origin,...mode}={}){
 const db=new SqliteDatabase(':memory:');await migrate(db);t.after(()=>db.close());
 const mock={params:null,calls:[],mode};
 async function fetchImpl(input,options={}){
  const url=new URL(input);mock.calls.push({url:url.origin+url.pathname,method:options.method||'GET'});
  if(url.pathname.endsWith('/certs')||url.pathname.endsWith('/auth/keys'))return Response.json({keys:[jwk]});
  if(url.pathname==='/sns/oauth2/access_token')return new Response(JSON.stringify({access_token:'test-wechat-access-token',openid:'wechat-subject'}),{headers:{'Content-Type':'text/plain'}});
  if(url.pathname==='/sns/userinfo')return Response.json({openid:mode.wrongOpenid?'different-subject':'wechat-subject',nickname:'微信测试用户'});
  const form=new URLSearchParams(options.body);
  if(url.hostname==='oauth2.googleapis.com')assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),mock.params.get('code_challenge'));
  if(url.hostname==='appleid.apple.com'){
   const {payload,protectedHeader}=await jwtVerify(form.get('client_secret'),appleKey.publicKey,{issuer:'TEST_TEAM',audience:'https://appleid.apple.com',subject:'test.apple.service'});assert.equal(protectedHeader.alg,'ES256');assert.ok(payload.exp-payload.iat<=300);
  }
  assert.equal(form.get('redirect_uri'),publicUrl+`/api/auth/oauth/${mock.provider}/callback`);
  const stamp=Math.floor(Date.now()/1000),provider=mock.provider;
  const claims={nonce:mode.badNonce?'wrong':mock.params.get('nonce'),name:'第三方测试用户',email:'same-address@example.test',iat:stamp,exp:mode.expired?stamp-100:stamp+300,iss:mode.badIssuer?'https://invalid.test':provider==='google'?'https://accounts.google.com':'https://appleid.apple.com',aud:mode.badAudience?'wrong-client':credentials[provider].clientId,sub:'stable-provider-subject'};
  const signed=await new SignJWT(claims).setProtectedHeader({alg:'RS256',kid:'test-signing-key'}).sign(mode.badSignature?wrongRsa.privateKey:rsa.privateKey);
  return Response.json({id_token:signed,access_token:'test-unused-provider-token'});
 }
 const auth=localAuth(db,{options:{publicUrl,credentials:configured?credentials:{}},fetchImpl}),platform=createPlatform({db,authenticateUser:auth.user});auth.attach(platform.services);
 async function request(path,{method='GET',cookie,body,headers={}}={}){
  const req=new Request(publicUrl+path,{method,headers:{'x-zhiwu-client':'web',...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  try{return await auth.handle(req,'test-ip')||await platform.fetch(req);}catch(e){if(e instanceof ApiError)return Response.json({error:{code:e.code}},{status:e.status});throw e;}
 }
 async function start(provider='google'){
  const response=await request(`/api/auth/oauth/${provider}/start`,{method:'POST',body:{}});assert.equal(response.status,200);const data=await response.json(),url=new URL(data.authorization_url);mock.params=url.searchParams;mock.provider=provider;
  return {url,cookie:cookieFrom(response),state:url.searchParams.get('state'),response};
 }
 async function callback(flow,{provider=mock.provider,cookie=flow.cookie,code='one-time-code',state=flow.state,error,post=false}={}){
  const params=new URLSearchParams({state,...(code?{code}:{}),...(error?{error}:{})}),path=`/api/auth/oauth/${provider}/callback`;
  if(!post)return request(path+'?'+params,{cookie});
  return auth.handle(new Request(publicUrl+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',cookie},body:params.toString()}));
 }
 return {db,auth,platform,mock,request,start,callback};
}

test('未配置的第三方登录明确不可用，且不泄露配置',async t=>{
 const f=await fixture(t,{configured:false});const session=await(await f.request('/api/session')).json();assert.deepEqual(session.login_providers.map(p=>p.id),['wechat','google','apple']);assert.ok(session.login_providers.every(p=>!p.enabled));
 assert.equal((await f.request('/api/auth/oauth/google/start',{method:'POST',body:{}})).status,503);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM oauth_flows').get().n,0);assert.ok(!JSON.stringify(session).includes('clientSecret'));
});

test('授权启动要求同源且生成独立的 state、浏览器绑定和 PKCE',async t=>{
 const f=await fixture(t);assert.equal((await f.request('/api/auth/oauth/google/start',{method:'POST',body:{},headers:{Origin:'https://attacker.test'}})).status,403);
 const flow=await f.start();assert.equal(flow.url.origin,'https://accounts.google.com');assert.equal(flow.url.searchParams.get('code_challenge_method'),'S256');assert.equal(flow.url.searchParams.get('scope'),'openid email profile');assert.match(flow.response.headers.get('set-cookie'),/HttpOnly/);assert.match(flow.response.headers.get('set-cookie'),/SameSite=Lax; Secure/);
 const stored=f.db.sqlite.prepare('SELECT * FROM oauth_flows').get();assert.notEqual(stored.state_hash,flow.state);assert.ok(!JSON.stringify(stored).includes(flow.cookie.split('=')[1]));
});

test('缺少浏览器绑定或错误 state 不请求令牌、不创建账号',async t=>{
 const f=await fixture(t),flow=await f.start();for(const invalid of [{cookie:''},{state:'invalid-state'}]){const response=await f.callback(flow,invalid);assert.match(response.headers.get('location'),/oauth_expired/);assert.equal(response.headers.getSetCookie().filter(x=>x.startsWith('zw_session=')).length,0);}
 assert.equal(f.mock.calls.length,0);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM principals WHERE kind='human'").get().n,0);
 assert.equal((await f.callback(flow)).headers.get('location'),origin+'/');
});

test('Google 令牌验签后创建真实平台会话，回调只能使用一次',async t=>{
 const f=await fixture(t),flow=await f.start(),response=await f.callback(flow);assert.equal(response.status,303);assert.equal(response.headers.get('location'),origin+'/');assert.equal(response.headers.getSetCookie().length,2);
 const sessionCookie=response.headers.getSetCookie().find(x=>x.startsWith('zw_session=')).split(';')[0],session=await(await f.request('/api/session',{cookie:sessionCookie})).json();assert.equal(session.authenticated,true);assert.equal(session.setup_required,false);assert.equal(session.user.name,'第三方测试用户');
 const bootstrap=await(await f.request('/api/bootstrap',{cookie:sessionCookie})).json();assert.equal(bootstrap.conversations.length,1);
 const repeated=await f.callback(flow);assert.match(repeated.headers.get('location'),/oauth_expired/);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,1);
 const second=await f.start();assert.equal((await f.callback(second)).headers.get('location'),origin+'/');assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM principals WHERE kind='human'").get().n,1);
});

for(const flag of ['badNonce','badAudience','badIssuer','expired','badSignature'])test(`拒绝不可信身份令牌：${flag}`,async t=>{
 const f=await fixture(t,{[flag]:true}),response=await f.callback(await f.start());assert.match(response.headers.get('location'),/oauth_failed/);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,0);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM principals WHERE kind='human'").get().n,0);
});

test('相同邮箱不会把第三方身份绑定到已有账号',async t=>{
 const f=await fixture(t);const local=await(await f.request('/api/auth/register',{method:'POST',body:{name:'原邮箱用户',email:'same-address@example.test',password:'correct-horse-battery-staple'}})).json();const response=await f.callback(await f.start()),cookie=response.headers.getSetCookie().find(x=>x.startsWith('zw_session=')).split(';')[0],social=await(await f.request('/api/session',{cookie})).json();assert.notEqual(social.user.id,local.user.id);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM principals WHERE kind='human'").get().n,2);
});

test('Apple 使用 form_post、跨站安全绑定 Cookie 与服务端 ES256 客户端签名',async t=>{
 const f=await fixture(t),flow=await f.start('apple');assert.equal(flow.url.searchParams.get('response_mode'),'form_post');assert.match(flow.response.headers.get('set-cookie'),/SameSite=None; Secure/);
 const response=await f.callback(flow,{post:true});assert.equal(response.headers.get('location'),origin+'/');assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,1);
});

test('Apple 和微信在本地 HTTP 地址显示域名条件未满足，Google 支持回环调试',async t=>{
 const ip=await fixture(t,{publicUrl:'https://192.0.2.5'});assert.ok((await(await ip.request('/api/auth/providers')).json()).providers.every(p=>!p.enabled));const f=await fixture(t,{publicUrl:'http://127.0.0.1:4317'});const providers=(await(await f.request('/api/auth/providers')).json()).providers;assert.equal(providers.find(p=>p.id==='google').enabled,true);for(const id of ['wechat','apple']){assert.equal(providers.find(p=>p.id===id).status,'domain_required');assert.equal((await f.request(`/api/auth/oauth/${id}/start`,{method:'POST',body:{}})).status,503);}
});

test('微信扫码授权兑换 code，校验用户标识后创建平台会话',async t=>{
 const f=await fixture(t),flow=await f.start('wechat');assert.equal(flow.url.origin,'https://open.weixin.qq.com');assert.equal(flow.url.searchParams.get('scope'),'snsapi_login');const response=await f.callback(flow);assert.equal(response.headers.get('location'),origin+'/');assert.equal(f.mock.calls.length,2);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,1);
});

test('微信用户标识不一致、取消授权时不签发会话',async t=>{
 const f=await fixture(t,{wrongOpenid:true});assert.match((await f.callback(await f.start('wechat'))).headers.get('location'),/oauth_failed/);assert.match((await f.callback(await f.start('wechat'),{code:null})).headers.get('location'),/oauth_cancelled/);const cancelled=await f.callback(await f.start('google'),{error:'access_denied'});assert.match(cancelled.headers.get('location'),/oauth_cancelled/);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,0);
});

test('Node HTTP 适配器将会话和流程清理 Cookie 分别发送',async t=>{
 let params;const app=await startServer({port:0,databasePath:':memory:',references:false,oauthOptions:{options:{credentials:{google:credentials.google}},fetchImpl:async(input,options={})=>{
  if(new URL(input).pathname.endsWith('/certs'))return Response.json({keys:[jwk]});const stamp=Math.floor(Date.now()/1000);return Response.json({id_token:await new SignJWT({nonce:params.get('nonce'),sub:'http-subject',iss:'https://accounts.google.com',aud:credentials.google.clientId,iat:stamp,exp:stamp+300}).setProtectedHeader({alg:'RS256',kid:'test-signing-key'}).sign(rsa.privateKey)});
 }}});t.after(()=>app.close());const response=await fetch(app.url+'/api/auth/oauth/google/start',{method:'POST',headers:{'x-zhiwu-client':'web','Content-Type':'application/json'},body:'{}'});params=new URL((await response.json()).authorization_url).searchParams;const callback=await fetch(app.url+'/api/auth/oauth/google/callback?'+new URLSearchParams({state:params.get('state'),code:'test-code'}),{redirect:'manual',headers:{cookie:cookieFrom(response)}});assert.equal(callback.status,303);assert.equal(callback.headers.getSetCookie().length,2);assert.ok(callback.headers.getSetCookie().some(x=>x.startsWith('zw_session=')));
});
