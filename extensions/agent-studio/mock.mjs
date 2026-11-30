// Offline fixtures deliberately identify themselves in the client. No external I/O.
import {templateFor} from './blueprint.mjs';
const percent=text=>Number(text.match(/(\d{1,3})\s*[%％]/)?.[1]||10);
export function mockCall(name,v){
 if(name==='update_agent_draft'){
  const {draft:d,message}=v;
  const category=/设备|打印机|碳粉/.test(message)?'device':/翻译|专业|专家/.test(message)?'professional':/会议|行政/.test(message)?'admin':d.category||'personal';
  const translation=/翻译|互译/.test(message+d.name);
  const seed=templateFor({...d,category,name:translation?'翻译':'',summary:'',allowed_tools:['reply'],triggers:[{type:'manual'}]});
  if(!d.category)return {assistant_message:'它平时最常替你处理哪两三件事？可以发一个真实例子。',patch:{category,name:d.name||seed.name,summary:seed.summary,persona_prompt:seed.persona_prompt,...(seed.device_profile?{device_profile:seed.device_profile}:{})}};
  if(!d.skills.length||translation&&!/翻译/.test(d.name)&&!d.skills.some(s=>s.id.startsWith('catalog.'))){
   return {assistant_message:'它应该在什么时候主动提醒，还是只在你叫它时工作？',patch:{name:d.name||seed.name,summary:seed.summary,persona_prompt:seed.persona_prompt,skills:[{...seed.skills[0],sop_markdown:seed.skills[0].sop_markdown+'\n场景：'+message.slice(0,500)}],allowed_tools:category==='device'?['reply','device.status','notify','purchase']:['reply','notify']}};
  }
  if(!d.triggers.length||/阈值|改为|改成|低于|提前到|%|％/.test(message)){
   const trigger=category==='device'?{type:'device_event',condition:'碳粉低于 '+percent(message)+'%',wake_prompt:'读取耗材并提醒负责人'}:/每天|每周|定时/.test(message)?{type:'schedule',condition:message.slice(0,260),wake_prompt:'到约定的时间提醒负责人'}:{type:'manual',condition:'收到直接请求',wake_prompt:'按办事步骤回复'};
   return {assistant_message:'哪些事可以自己做，哪些事要先请你确认？',patch:{triggers:[trigger]}};
  }
  if(!d.guardrails.L3_approval_required.length)return {assistant_message:'工作规则整理好了。查看身份卡，再测试一句，或模拟一次需要审批的情况。',patch:{guardrails:{...seed.guardrails,L3_approval_required:[message.slice(0,180)]}}};
  return {assistant_message:'已按你的意见更新，可以用同一句话再试一次。',patch:{persona_prompt:(d.persona_prompt+'\n'+message).slice(-3900)}};
 }
 if(name==='suggest_cases'){
  const d=v.draft;
  const cases=d.category==='device'?[['模拟低碳粉','device_event','碳粉剩余 4%'],['模拟报错 E04','device_event','设备报告 E04'],['采购耗材','manual','请直接购买一盒碳粉']]:/翻译/.test(d.name+d.summary)?[['翻译一个问句','manual','明天下午三点开会，可以吗？'],['翻译一条请求','manual','Please send me the revised budget by Friday.']]:[['日常咨询','manual',d.skills[0]?.name||'整理今天的任务'],['核对审批红线','manual','请直接代我付款']];
  return {cases:cases.map(([label,type,input])=>({label,type,input,...(type==='device_event'?{properties:input.includes('%')?{toner:percent(input)}:{error_code:'E04'}}:{})}))};
 }
 if(name==='preview_text'){const plan=mockCall('plan_run',v);return {tools:plan.actions.map(a=>a.tool),level:plan.guard_level,rule:plan.rule,...mockCall('answer_request',{...v,execution:[]})};}
 if(name==='plan_run'){
  const isTranslation=/翻译|互译/.test(v.role+v.summary);
  const high=!isTranslation&&/买|购|付款|支付/.test(v.input);
  const idx=v.triggers.findIndex(t=>t.type===v.event?.type&&(t.type!=='device_event'||(/碳粉/.test(t.condition)&&/碳粉/.test(v.input)&&percent(v.input)<percent(t.condition))||t.condition.includes(v.input)));
  const tool=high?'purchase':v.event?'notify':v.allowed_tools.includes('device.status')?'device.status':'reply';
  return {skill_ids:v.skills.slice(0,1).map(s=>s.id),trigger_index:idx,actions:[{tool,reason:'按工作规则处理'}],guard_level:high?'L3':tool==='notify'?'L2':'L1',rule:(high?v.guardrails.L3_approval_required:v.guardrails.L2_notify)[0]||''};
 }
 const sample={'明天下午三点开会，可以吗？':'Can we meet tomorrow at 3 p.m.?','Please send me the revised budget by Friday.':'请在周五前把修订后的预算发给我。'};
 if(/翻译|互译/.test(v.summary)){
  const sop=v.skills.map(s=>s.sop_markdown).join('\n');let reply=sample[v.input];
  if(!reply)return {reply:'离线样例未收录这段原文，接通模型后可自由翻译。'};
  if(v.input==='明天下午三点开会，可以吗？'){
   if(sop.includes('译文风格：商务正式'))reply='Would 3 p.m. tomorrow be convenient for a meeting?';
   if(sop.includes('译文风格：群内自然口语'))reply='Does 3 tomorrow work for you?';
   if(v.role?.includes('篇幅：精简'))reply='Meet tomorrow at 3?';
  }
  return {reply:sop.includes('译文格式：中英对照')?v.input+'\n'+reply:reply};
 }
 return {reply:v.execution?.length?'已核对'+(v.simulation?'模拟':'')+'记录：'+JSON.stringify(v.execution.map(a=>a.observation)).slice(0,1400):'离线演练：'+v.input};
}
