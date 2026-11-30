import {fail} from '../../core/util.mjs';
import {applyPatch} from './blueprint.mjs';
import {capabilityCards,configureCard} from './capability-cards.mjs';

const options={
 translate:{tone:['译文风格','商务正式','群内自然口语','严格保留术语与格式'],format:['译文格式','只给译文','中英对照'],abbr:['英文缩写','补充中文注释','保留原样']},
 minutes:{order:['纪要顺序','先列决议，再列待办','按负责人整理行动项']},
 summary:{length:['摘要格式','用三句话概括','分点列出结论和依据']},
 work:{approval:['建单前','自动建单','超 300 元先确认','每次建单先确认']},
 device:{threshold:['碳粉低于','5%','10%','20%'],wake:['巡检时机','收到请求时','设备上报异常时','每小时']},
 notify:{remind:['提醒内容','待办临近截止时提醒我','只提醒需要我处理的异常']},
 style:{tone:['语气','专业严谨','平实自然','自然亲切'],length:['篇幅','精简','适中','详细'],format:['排版','连贯短文','段落小标题','分点列出']}
};
const bundles={device:['设备巡检与报修',['device','work','notify']],admin:['会议跟进',['minutes','work','notify']],professional:['双语文档处理',['translate','summary']],personal:['个人事务整理',['summary','notify']]};
const samples={translate:'明天下午三点开会，可以吗？',minutes:'周三例会决定下周试用新版。林悦周五前整理反馈，陈齐负责通知。',summary:'本月完成两轮试用。参与人数由 8 人增加到 15 人。反馈集中在提醒时间，下一轮先调整提醒。',work:'创建一个工作单，安排小林周五前核对投影仪，预算 450 元。',device:'查看打印机的耗材和运行状态。',notify:'请提醒我周五下班前提交例会纪要。'};
const guardKeys=['L1_auto','L2_notify','L3_approval_required'];
const guardModes=['自动执行','做完知会','先问过我'];
const guardNames={'reply':'回复咨询','notify':'会话提醒','device.status':'读取设备状态','work_item.create':'创建工作单'};
const has=(d,id)=>d.skills.some(s=>s.id==='catalog.'+id);
const workflowId='workflow.device-repair';
const workflowTrigger={type:'device_event',condition:'设备报告故障',wake_prompt:'读取设备状态，在当前会话提醒，并创建报修工作单。'};
const thresholdRule='创建工作单时，预算超 300 元或金额不明确须确认';
const wakeRules=[
 {type:'manual',condition:'收到直接请求',wake_prompt:'按对应能力处理当前请求'},
 {type:'device_event',condition:'设备报告异常',wake_prompt:'核对设备异常并在会话中说明情况。'},
 {type:'schedule',condition:'每小时巡检',wake_prompt:'核对设备状态并汇报异常。'}
];
function adjustLines(source,label,value){
 const lines=source.split('\n').filter(line=>!line.startsWith(label+'：'));
 return [...lines,label+'：'+value].filter(Boolean).join('\n');
}
function ruleFor(tool,mode){return guardNames[tool]+'：'+mode;}
function applyGuard(draft,tool,mode,threshold=false){
 if(!draft.allowed_tools.includes(tool)||!guardNames[tool]||!guardModes.includes(mode))fail(400,'STUDIO_GUARD','请选择已启用的操作和处理方式。');
 const ownRules=guardModes.map(m=>ruleFor(tool,m));
 if(tool==='work_item.create')ownRules.push(thresholdRule);
 const rails=Object.fromEntries(guardKeys.map(k=>[k,draft.guardrails[k].filter(s=>!ownRules.includes(s))]));
 rails[guardKeys[guardModes.indexOf(mode)]].push(threshold?thresholdRule:ruleFor(tool,mode));
 return applyPatch(draft,{guardrails:rails});
}
function replaceWake(triggers,index){
 const match=t=>t.wake_prompt===workflowTrigger.wake_prompt||wakeRules.some(w=>w.condition===t.condition&&w.type===t.type);
 return [...triggers.filter(t=>!match(t)),wakeRules[index]];
}
export function withoutBrokenWorkflow(draft){
 if(!draft.skills.some(s=>s.id===workflowId))return draft;
 if(['device','work','notify'].every(id=>has(draft,id))&&draft.triggers.some(t=>t.wake_prompt===workflowTrigger.wake_prompt))return draft;
 return applyPatch(draft,{skills:draft.skills.filter(s=>s.id!==workflowId),triggers:draft.triggers.filter(t=>t.wake_prompt!==workflowTrigger.wake_prompt)});
}
export function designerState(d){
 const bundle=bundles[d.category]||bundles.personal,controls={};
 for(const [id,fields] of Object.entries(options)){
  const skill=d.skills.find(s=>s.id==='catalog.'+id);
  if(id!=='style'&&!skill)continue;
  const lines=(skill?.sop_markdown||d.persona_prompt).split('\n');
  controls[id]=Object.entries(fields).map(([key,[label,...choices]])=>{
   let value=choices.find(v=>lines.includes(label+'：'+v))||'';
   if(id==='work'&&key==='approval'){
    value=d.guardrails.L3_approval_required.includes(thresholdRule)?choices[1]:d.guardrails.L3_approval_required.includes(ruleFor('work_item.create',guardModes[2]))?choices[2]:d.guardrails.L1_auto.includes(ruleFor('work_item.create',guardModes[0]))?choices[0]:'';
   }
   if(key==='threshold')value=choices.find(v=>d.triggers.some(t=>t.condition==='碳粉低于 '+v))||'';
   if(key==='wake')value=choices[wakeRules.findIndex(w=>d.triggers.some(t=>t.condition===w.condition&&t.type===w.type))]||'';
   return {key,label,choices,value};
  });
 }
 const guards=d.allowed_tools.filter(t=>guardNames[t]).map(tool=>({tool,label:guardNames[tool],mode:guardModes.find((m,i)=>d.guardrails[guardKeys[i]].includes(ruleFor(tool,m)))||''}));
 return {controls,guards,guard_modes:guardModes,bundle:{name:bundle[0],ids:bundle[1]},can_link:['device','work','notify'].every(id=>has(d,id)),linked:d.skills.some(s=>s.id===workflowId),samples};
}
export function adjustDraft(d,input){
 const {kind,id,key,value}=input;
 if(kind==='bundle'){
  const {name,ids}=designerState(d).bundle;
  return {draft:ids.reduce((next,card)=>configureCard(next,card,true),d),reply:'已装好「'+name+'」。可以继续调整每项能力。'};
 }
 if(kind==='link'){
  if(!designerState(d).can_link)fail(400,'STUDIO_FLOW','请先添加设备状态、创建工作单和会话提醒。');
  if(!['linked','independent'].includes(value))fail(400,'STUDIO_FLOW','请选择组合方式。');
  const skills=d.skills.filter(s=>s.id!==workflowId),triggers=d.triggers.filter(t=>t.wake_prompt!==workflowTrigger.wake_prompt);
  if(value==='linked'){
   skills.push({id:workflowId,name:'设备报修流程',description:'收到设备故障事件时，按顺序处理提醒和报修。',sop_markdown:workflowTrigger.wake_prompt});
   triggers.push(workflowTrigger);
  }
  return {draft:applyPatch(d,{skills,triggers}),reply:value==='linked'?'已串联。设备报告故障时，先核对状态，再提醒并建报修单。':'这三项能力将独立使用。'};
 }
 if(kind==='guard')return {draft:applyGuard(d,id,value),reply:'已设置「'+guardNames[id]+'」的处理方式：'+value+'。'};
 if(kind==='wake'){
  const index=['manual','event','hourly'].indexOf(value);
  if(index<0||index===1&&!has(d,'device'))fail(400,'STUDIO_TRIGGER','请选择适合当前能力的触发时机。');
  return {draft:applyPatch(d,{triggers:replaceWake(d.triggers,index),skills:d.skills.filter(s=>s.id!==workflowId)}),reply:'已设置触发时机：'+wakeRules[index].condition+'。'};
 }
 const field=Object.hasOwn(options,id)&&Object.hasOwn(options[id],key)?options[id][key]:null;
 if(kind!=='option'||!field||!field.slice(1).includes(value)||id!=='style'&&!has(d,id))fail(400,'STUDIO_OPTION','请选择当前能力提供的选项。');
 const [label]=field;
 let next=d;
 if(id==='style')next=applyPatch(d,{persona_prompt:adjustLines(d.persona_prompt,label,value)});
 else if(key==='approval'){
  next=applyGuard(d,'work_item.create',value===field[1]?guardModes[0]:guardModes[2],value===field[2]);
 }else if(key==='wake'){
  next=adjustDraft(d,{kind:'wake',value:['manual','event','hourly'][field.indexOf(value)-1]}).draft;
 }else if(key==='threshold'){
  next=applyPatch(d,{triggers:[...d.triggers.filter(t=>!/^碳粉低于 \d+%$/.test(t.condition)),{type:'device_event',condition:'碳粉低于 '+value,wake_prompt:'读取耗材并提醒负责人。'}]});
 }else{
  next=applyPatch(d,{skills:d.skills.map(s=>s.id==='catalog.'+id?{...s,sop_markdown:adjustLines(s.sop_markdown,label,value)}:s)});
 }
 return {draft:next,reply:(capabilityCards.find(c=>c.id===id)?.name||'回复')+'的'+label+'已设为「'+value+'」。'};
}
export function requiresWorkApproval(rule,input){
 if(rule!==thresholdRule)return true;
 if(/[万千百亿]|美元|欧元|日元|加元|港元|澳元|[$€£]/u.test(input))return true;
 const amounts=[...input.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*元/g)];
 return amounts.length!==1||Number(amounts[0][1].replaceAll(',',''))>300;
}
export function linkedFault(d,event){
 if(event?.type!=='device_event'||!d.skills.some(s=>s.id===workflowId)||!['device','work','notify'].every(id=>has(d,id)))return false;
 return ['error','fault','offline','critical','故障','离线'].includes(event.status)||!!event.properties?.error_code&&!['0','ok','none'].includes(String(event.properties.error_code).toLowerCase());
}
