import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthFlow,chooseAuthMode,advanceAuthFlow,editAuthField,backAuthFlow,rememberAuthInput,authInputValue,recoverAuthSession,authCredentials,authInput,authVisual} from '../web/auth-flow.js';
import {createAuthConversationUI} from '../web/auth-conversation.js';
import {createAuthRequest} from '../web/auth-request.js';
import {startServer} from '../server/node.mjs';

test('邮箱直接开始登录，状态机不保留密码，编辑字段仍可继续',()=>{
 const flow=createAuthFlow();advanceAuthFlow(flow,'moon@example.test');assert.equal(flow.step,'password');assert.equal(flow.email,'moon@example.test');assert.equal(authVisual(flow),'private');
 const password='Transient-password-2026!';assert.deepEqual(authCredentials(flow,password),{email:flow.email,password});assert.ok(!JSON.stringify(flow).includes(password));
 editAuthField(flow,'email');advanceAuthFlow(flow,'second@example.test');assert.equal(flow.step,'password');assert.equal(flow.email,'second@example.test');assert.equal(authInput(flow).autocomplete,'current-password');
 editAuthField(flow,'email');chooseAuthMode(flow,'register');assert.equal(flow.step,'email');advanceAuthFlow(flow,'third@example.test');assert.equal(flow.step,'name');
});
test('注册对话、称呼、模式切换和输入约束与现有接口一致',()=>{
 const flow=createAuthFlow();advanceAuthFlow(flow,'我第一次来');assert.equal(flow.mode,'register');assert.equal(flow.step,'email');assert.throws(()=>advanceAuthFlow(flow,'invalid'));
 advanceAuthFlow(flow,'  NEW@EXAMPLE.TEST  ');assert.equal(flow.email,'new@example.test');advanceAuthFlow(flow,'叫我 小张');assert.equal(flow.name,'小张');assert.equal(flow.step,'password');
 assert.throws(()=>authCredentials(flow,'short'));assert.equal(authInput(flow).autocomplete,'new-password');chooseAuthMode(flow,'login');assert.equal(flow.step,'password');assert.equal(authCredentials(flow,'short').name,undefined);
 chooseAuthMode(flow,'register');editAuthField(flow,'name');assert.throws(()=>advanceAuthFlow(flow,'x'.repeat(51)));advanceAuthFlow(flow,'新的称呼');assert.equal(flow.step,'password');
 const sentence=createAuthFlow();advanceAuthFlow(sentence,'我第一次来，邮箱是new.person@example.test');assert.equal(sentence.email,'new.person@example.test');assert.equal(sentence.step,'name');
});
test('未识别的表达给出引导，机器人状态反映输入、请求、结果与错误',()=>{
 const flow=createAuthFlow();advanceAuthFlow(flow,'你能做什么？');assert.equal(flow.step,'welcome');assert.match(flow.notice,/登录或创建账号/);assert.equal(authVisual(flow,{focused:true}),'listening');assert.equal(authVisual(flow,{busy:true}),'verifying');assert.equal(authVisual(flow,{error:'验证未通过'}),'error');
 flow.user={id:'test',name:'小张'};flow.step='networks';assert.equal(authVisual(flow),'choosing');flow.loadingNetworks=true;assert.equal(authVisual(flow,{busy:true}),'entering');assert.equal(editAuthField(flow,'email'),false);assert.equal(chooseAuthMode(flow,'register'),false);flow.step='entering';assert.equal(authVisual(flow,{busy:true}),'entering');flow.step='success';assert.equal(authVisual(flow,{busy:true}),'success');
});
test('对话输出转义用户内容，密码输入永不写入对话或 HTML value',()=>{
 const flow=createAuthFlow('register');advanceAuthFlow(flow,'new@example.test');advanceAuthFlow(flow,'<script>alert(1)</script>');const ui={authFlow:flow,authBusy:false,authSocialBusy:'',authError:'',authSocialNotice:'',authMode:'local'};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const view=createAuthConversationUI({getState:()=>({ui}),esc,icon:n=>`<i>${n}</i>`,renderSocialLogin:()=>''});
 const password='Should-never-appear-in-transcript!';authCredentials(flow,password);const html=view.render();assert.ok(!html.includes(password));assert.ok(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);assert.match(html,/id="auth-password"[^>]*value=""/);assert.match(html,/autocomplete="new-password"/);assert.ok(!html.includes('auth-tab-login'));
});
test('密码和错误重试时修改账号入口固定在输入区，验证中不可修改，认证后不再显示',()=>{
 const flow=createAuthFlow();advanceAuthFlow(flow,'typo@example.test');const ui={authFlow:flow,authBusy:false,authSocialBusy:'',authError:'邮箱或密码不正确',authSocialNotice:'',authMode:'local'};
 const view=createAuthConversationUI({getState:()=>({ui}),esc:v=>String(v??''),icon:()=>'',renderSocialLogin:()=>''});
 const html=view.render();assert.ok(html.indexOf('auth-account-context')>html.indexOf('auth-dialogue-bottom'));assert.match(html,/data-field="email" >修改账号<\/button>/);
 assert.equal(editAuthField(flow,'email'),true);assert.equal(authInput(flow).type,'email');assert.equal(flow.email,'typo@example.test');advanceAuthFlow(flow,'correct@example.test');assert.equal(flow.step,'password');assert.equal(authCredentials(flow,'existing-secret').email,'correct@example.test');
 ui.authBusy=true;flow.step='verifying';assert.match(view.render(),/data-field="email" disabled>修改账号<\/button>/);
 ui.authBusy=false;flow.user={id:'user',name:'用户'};flow.step='networks';assert.ok(!view.render().includes('auth-account-context'));
});
test('逐步返回与登录注册来回切换保留公开草稿，未确认的修改不能跳过',()=>{
 const flow=createAuthFlow();rememberAuthInput(flow,'first@example.test');chooseAuthMode(flow,'register');assert.equal(flow.step,'email');assert.equal(authInputValue(flow),'first@example.test');advanceAuthFlow(flow,authInputValue(flow));
 rememberAuthInput(flow,'尚未提交的称呼');chooseAuthMode(flow,'login');assert.equal(flow.step,'password');chooseAuthMode(flow,'register');assert.equal(flow.step,'name');assert.equal(authInputValue(flow),'尚未提交的称呼');advanceAuthFlow(flow,authInputValue(flow));
 rememberAuthInput(flow,'Password-is-private!');assert.ok(!JSON.stringify(flow).includes('Password-is-private!'));
 assert.equal(backAuthFlow(flow),true);assert.equal(flow.step,'name');assert.equal(authInputValue(flow),'尚未提交的称呼');backAuthFlow(flow);assert.equal(flow.step,'email');rememberAuthInput(flow,'edited-but-incomplete@');chooseAuthMode(flow,'login');assert.equal(flow.step,'email');assert.equal(authInputValue(flow),'edited-but-incomplete@');assert.throws(()=>advanceAuthFlow(flow,authInputValue(flow)));assert.equal(flow.email,'first@example.test');
 advanceAuthFlow(flow,'correct@example.test');assert.equal(flow.step,'password');backAuthFlow(flow);backAuthFlow(flow);assert.equal(flow.step,'welcome');assert.equal(backAuthFlow(flow),false);chooseAuthMode(flow,'login');assert.equal(flow.step,'password');
 for(const step of ['verifying','networks','entering','success']){flow.step=step;assert.equal(backAuthFlow(flow),false);assert.equal(editAuthField(flow,'email'),false);assert.equal(chooseAuthMode(flow,'register'),false);}
});
test('频道断线可重试，身份过期与账号变化返回私密验证且仍能修改账号',()=>{
 const flow=createAuthFlow();advanceAuthFlow(flow,'review@example.test');flow.user={id:'original'};flow.workspaces=[{id:'workspace'}];flow.step='entering';flow.entering=true;
 assert.match(recoverAuthSession(flow,{code:'NETWORK_ERROR'}),/重试/);assert.equal(flow.step,'networks');assert.equal(flow.user.id,'original');assert.equal(flow.entering,false);
 assert.match(recoverAuthSession(flow,{status:401}),/重新验证/);assert.equal(flow.step,'password');assert.equal(flow.user,null);assert.deepEqual(flow.workspaces,[]);assert.equal(editAuthField(flow,'email'),true);advanceAuthFlow(flow,'correct@example.test');
 flow.user={id:'original'};flow.step='entering';assert.match(recoverAuthSession(flow,{code:'ACCOUNT_CHANGED'}),/重新验证/);assert.equal(flow.step,'password');assert.equal(chooseAuthMode(flow,'register'),true);assert.equal(flow.step,'name');
 const restored=createAuthFlow();restored.user={id:'restored'};restored.step='networks';recoverAuthSession(restored,{status:401});assert.equal(restored.step,'email');assert.equal(authInput(restored).name,'email');assert.throws(()=>authCredentials({...restored,step:'password'},'existing-password'));
});
test('注册冲突提供直接登录，表单校验可原地重试且返回入口始终在输入区',()=>{
 const flow=createAuthFlow('register');advanceAuthFlow(flow,'existing@example.test');advanceAuthFlow(flow,'用户');const ui={authFlow:flow,authError:'此邮箱已注册，请登录',authErrorCode:'ACCOUNT_EXISTS'};
 const view=createAuthConversationUI({getState:()=>({ui}),esc:v=>String(v??''),icon:()=>'',renderSocialLogin:()=>''});let html=view.render();assert.match(html,/data-mode="login" >直接登录/);assert.match(html,/novalidate/);assert.match(html,/data-action="auth-back"/);
 chooseAuthMode(flow,'login');assert.equal(flow.step,'password');assert.equal(authCredentials(flow,'previous-password').email,'existing@example.test');
 flow.step='welcome';ui.authConnectionError=true;ui.authError='连接超时';html=view.render();assert.match(html,/auth-retry-session/);
});
test('身份请求超时会中止连接并释放调用，后续请求可以成功，服务端错误保持原样',async()=>{
 let attempts=0,busy=false;
 const request=createAuthRequest(async(path,{signal})=>{if(++attempts>1)return {ok:true};return new Promise((resolve,reject)=>{const keepAlive=setTimeout(()=>resolve({late:true}),1000);signal.addEventListener('abort',()=>{clearTimeout(keepAlive);reject(signal.reason);},{once:true});});},{timeoutMs:15});
 busy=true;try{await assert.rejects(request('/api/session'),{code:'REQUEST_TIMEOUT'});}finally{busy=false;}assert.equal(busy,false);assert.deepEqual(await request('/api/session'),{ok:true});
 const conflict=Object.assign(new Error('此邮箱已注册'),{code:'ACCOUNT_EXISTS',status:409});await assert.rejects(createAuthRequest(async()=>{throw conflict;})('/api/auth/register'),error=>error===conflict);
});
test('对话式注册与登录复用真实接口，多频道在认证后可读取，错误密码不泄露频道',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());const headers={'x-zhiwu-client':'web','Content-Type':'application/json'};let cookie;
 async function request(path,data){const r=await fetch(app.url+path,{method:data?'POST':'GET',headers:{...headers,...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;return {status:r.status,value:await r.json()};}
 const flow=createAuthFlow();advanceAuthFlow(flow,'我第一次来');advanceAuthFlow(flow,'conversation@example.test');advanceAuthFlow(flow,'对话注册');const secret='Conversation-login-2026!';const registered=await request('/api/auth/register',authCredentials(flow,secret));assert.equal(registered.status,200);assert.equal(registered.value.user.name,'对话注册');assert.ok(!JSON.stringify(flow).includes(secret));await request('/api/workspaces',{name:'另一个工作网络#091246'});assert.equal((await request('/api/workspaces')).value.workspaces.length,2);assert.equal((await request('/api/auth/login',{email:flow.email,password:'wrong'})).status,401);assert.equal((await request('/api/session')).value.user.id,registered.value.user.id);assert.equal(app.db.sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,0);await request('/api/auth/logout',{});cookie='';
 assert.equal((await request('/api/workspaces')).status,401);const duplicate=createAuthFlow('register');advanceAuthFlow(duplicate,'conversation@example.test');advanceAuthFlow(duplicate,'重复注册');const conflict=await request('/api/auth/register',authCredentials(duplicate,secret));assert.equal(conflict.status,409);assert.equal(conflict.value.error.code,'ACCOUNT_EXISTS');chooseAuthMode(duplicate,'login');assert.equal((await request('/api/auth/login',authCredentials(duplicate,secret))).status,200);await request('/api/auth/logout',{});cookie='';
 const login=createAuthFlow();advanceAuthFlow(login,'typo@example.test');assert.equal((await request('/api/auth/login',authCredentials(login,secret))).status,401);editAuthField(login,'email');advanceAuthFlow(login,'conversation@example.test');assert.equal((await request('/api/auth/login',authCredentials(login,'wrong'))).status,401);assert.equal((await request('/api/workspaces')).status,401);const signed=await request('/api/auth/login',authCredentials(login,secret));assert.equal(signed.status,200);const networks=await request('/api/workspaces');assert.equal(networks.value.workspaces.length,2);assert.equal(signed.value.user.id,registered.value.user.id);
});
