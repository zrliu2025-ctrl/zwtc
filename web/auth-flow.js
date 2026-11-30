// Guided authentication owns only non-secret conversation state.
// Passwords are accepted transiently by authCredentials, never retained here.
const emailPattern=/^[^\s@]{1,80}@[^\s@.]{1,80}\.[^\s@]{1,40}$/;
export function createAuthFlow(mode='login'){
 return {mode:mode==='register'?'register':'login',step:'welcome',email:'',name:'',drafts:{email:'',name:''},intentChosen:false,notice:'',user:null,workspaces:[],selectedWorkspaceId:'',loadingNetworks:false,entering:false};
}
const editable=flow=>!flow.user&&['welcome','email','name','password'].includes(flow.step);
function emailFromText(input){return input.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/)?.[0]||(emailPattern.test(input)?input:null);}
export function rememberAuthInput(flow,value){
 if(!editable(flow))return;
 if(['email','name'].includes(flow.step))flow.drafts[flow.step]=String(value??'');
 else if(flow.step==='welcome'){const email=emailFromText(String(value??'').trim());if(email)flow.drafts.email=email;}
}
export function authInputValue(flow){return flow.step==='email'?flow.drafts.email:flow.step==='name'?flow.drafts.name:'';}
export function chooseAuthMode(flow,mode){
 if(!editable(flow))return false;
 const editing=flow.step;
 flow.mode=mode==='register'?'register':'login';flow.intentChosen=true;flow.notice='';
 flow.step=editing==='email'||flow.drafts.email!==flow.email?'email':emailPattern.test(flow.email)?flow.mode==='register'&&(!flow.name||editing==='name'||flow.drafts.name!==flow.name)?'name':'password':'email';return true;
}
function acceptEmail(flow,value){flow.drafts.email=value;const email=value.trim().toLowerCase();if(!emailPattern.test(email))throw new Error('邮箱好像还不完整，请检查后再继续。');flow.email=email;flow.drafts.email=email;flow.step=flow.mode==='register'&&(!flow.name||flow.drafts.name!==flow.name)?'name':'password';flow.notice='';}
export function advanceAuthFlow(flow,value){
 const input=String(value||'').trim();
 if(flow.step==='welcome'){
  const registration=/(第一次|初次|注册|创建账号|新用户|新账号)/.test(input),login=/(登录|登陆|已有|有账号|继续)/.test(input);
  if(registration)flow.mode='register';else if(login)flow.mode='login';
  const candidate=emailFromText(input);
  if(candidate){flow.intentChosen=true;acceptEmail(flow,candidate);return;}
  if(registration||login){chooseAuthMode(flow,flow.mode);return;}
  flow.notice='我可以帮你登录或创建账号。告诉我邮箱，或者说「我第一次来」。';return;
 }
 if(flow.step==='email'){acceptEmail(flow,input);return;}
 if(flow.step==='name'){
  flow.drafts.name=String(value??'');const name=input.replace(/^(叫我|我叫)\s*/,'').trim();if(!name||name.length>50)throw new Error('告诉我一个 1 到 50 字的称呼就好。');flow.name=name;flow.drafts.name=name;flow.step='password';flow.notice='';return;
 }
 throw new Error('请完成当前的身份验证。');
}
export function editAuthField(flow,field){if(!editable(flow)||!['email','name'].includes(field)||field==='name'&&(flow.mode!=='register'||!flow.email))return false;flow.step=field;flow.notice='';return true;}
export function backAuthFlow(flow){
 if(!editable(flow))return false;const previous={email:'welcome',name:'email',password:flow.mode==='register'?'name':'email'}[flow.step];if(!previous)return false;
 flow.step=previous;flow.notice='';return true;
}
export function recoverAuthSession(flow,error){
 flow.loadingNetworks=false;flow.entering=false;
 if(error.status===401||error.code==='ACCOUNT_CHANGED'){flow.user=null;flow.workspaces=[];flow.selectedWorkspaceId='';flow.step=emailPattern.test(flow.email)?'password':'email';return error.code==='ACCOUNT_CHANGED'?'账号状态已变化，请重新验证后继续。':'登录状态已过期，请重新验证。';}
 flow.step='networks';return ['NETWORK_ERROR','REQUEST_TIMEOUT'].includes(error.code)?'身份已确认，频道暂时未能载入。连接恢复后重试即可。':error.message;
}
export function authCredentials(flow,password){
 if(flow.step!=='password')throw new Error('请先完成邮箱和称呼。');
 if(!emailPattern.test(flow.email)||flow.mode==='register'&&(!flow.name||flow.name.length>50))throw new Error('请先确认邮箱和称呼，再进行身份验证。');
 if(typeof password!=='string'||!password.length||password.length>1024)throw new Error('请在私密输入区填写密码。');
 if(flow.mode==='register'&&password.length<12)throw new Error('为新账号设置至少 12 个字符的密码。');
 return {email:flow.email,...(flow.mode==='register'?{name:flow.name}:{}),password};
}
export function authInput(flow){
 const specs={welcome:{id:'auth-identity',name:'identity',type:'text',label:'告诉智物你的邮箱或登录意图',placeholder:'输入邮箱，或说「我第一次来」',autocomplete:'off',maxLength:240},email:{id:'auth-email',name:'email',type:'email',label:'登录邮箱',placeholder:'输入你的邮箱',autocomplete:'username',maxLength:203},name:{id:'auth-name',name:'name',type:'text',label:'你的称呼',placeholder:'怎么称呼你？',autocomplete:'name',maxLength:50},password:{id:'auth-password',name:'password',type:'password',label:flow.mode==='register'?'设置密码':'登录密码',placeholder:flow.mode==='register'?'设置至少 12 个字符的密码':'输入密码，完成身份验证',autocomplete:flow.mode==='register'?'new-password':'current-password',maxLength:1024}};
 return specs[flow.step]||null;
}
export function authVisual(flow,{busy=false,socialBusy='',error='',focused=false}={}){
 if(flow.step==='success')return 'success';
 if(error)return 'error';
 if(flow.step==='entering')return 'entering';
 if(flow.user&&flow.step==='networks')return flow.loadingNetworks?'entering':'choosing';
 if(busy||socialBusy||flow.step==='verifying')return 'verifying';
 if(flow.user)return 'choosing';
 if(flow.step==='password')return 'private';
 if(focused||['email','name'].includes(flow.step))return 'listening';
 return 'welcome';
}
export const authScenes={
 welcome:{scene:'agents',status:'准备好，与你一起开始',title:'从一句你好，开始协作',description:'告诉我你想怎样进入，我来陪你完成接下来的几步。',note:'每一种能力，都可连接',icon:'spark'},
 listening:{scene:'people',status:'正在关注你的输入',title:'我在这里，认真回应',description:'从认识你开始，让人与智能自然连接。',note:'你的每一步，都有回应',icon:'group'},
 private:{scene:'agents',status:'私密输入已就绪',title:'这一刻，留给你的私密输入',description:'密码只用于身份验证，不会出现在对话记录中。',note:'私密验证',icon:'lock'},
 verifying:{scene:'agents',status:'正在验证身份',title:'正在确认你的身份',description:'验证完成后，带你回到自己的工作网络。',note:'正在验证',icon:'shield'},
 choosing:{scene:'devices',status:'身份已确认',title:'选择今天的工作网络',description:'每个频道，连接属于这里的人、Agent 与设备。',note:'你的网络，已可连接',icon:'globe'},
 entering:{scene:'devices',status:'正在连接工作网络',title:'让协作，在这里汇合',description:'正在载入你的频道、伙伴和工作内容。',note:'正在进入频道',icon:'globe'},
 success:{scene:'devices',status:'一切就绪',title:'欢迎进入你的工作网络',description:'人与 Agent 的下一次共同创造，从这里开始。',note:'连接完成，一起工作',icon:'check'},
 error:{scene:'agents',status:'我们再确认一下',title:'别着急，我们继续',description:'邮箱与称呼会保留，我们再确认当前这一步。',note:'我在这里，陪你继续',icon:'help'}
};
