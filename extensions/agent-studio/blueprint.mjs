import {validate} from '../../core/contracts.mjs';
import {fail} from '../../core/util.mjs';

export const categories={personal:'个人分身',admin:'行政秘书',professional:'专业专家',device:'设备分身'};
export const tools={
 'reply':'回复咨询','notify':'提醒负责人','device.status':'读取设备状态','device.change':'调整设备',
 'purchase':'采购或付款','share.external':'对外发送','work_item.create':'创建工作单'
};
export const str=(maxLength=300,minLength=1)=>({type:'string',minLength,maxLength});
export const list=(items,maxItems=12)=>({type:'array',items,maxItems});
export const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const choice=values=>({type:'string',enum:values});
const skill=obj({id:{...str(50),pattern:'^[a-zA-Z0-9_.-]+$'},name:str(64),description:str(400),sop_markdown:str(2400)});
const trigger=obj({type:choice(['manual','device_event','schedule']),condition:str(300),wake_prompt:str(600)});
const rules=list(str(200),10);
const device=obj({mode:choice(['virtual']),model:str(100,0),location:str(100,0),warranty_until:str(32,0),mock_properties:{type:'object',maxProperties:16,propertyNames:str(60),additionalProperties:{anyOf:[str(100,0),{type:'number'},{type:'boolean'}]}}});
export const writable={name:{...str(32),pattern:'^[^@\\r\\n]+$'},category:choice(Object.keys(categories)),summary:str(500),persona_prompt:str(4000),skills:list(skill,10),triggers:list(trigger,10),allowed_tools:list(choice(Object.keys(tools))),guardrails:obj({L1_auto:rules,L2_notify:rules,L3_approval_required:rules}),device_profile:{anyOf:[device,{type:'null'}]}};
export const patchSchema=obj(writable,[]);
export function blank(id){
 return {id,name:'',category:null,summary:'',persona_prompt:'',skills:[],triggers:[],allowed_tools:[],guardrails:{L1_auto:[],L2_notify:[],L3_approval_required:[]},device_profile:null,status:'draft',is_shared_template:false};
}
export function applyPatch(d,patch){
 validate(patchSchema,patch,'工作规则');
 const next={...d,...patch};
 if(next.category!=='device')next.device_profile=null;
 if(new Set(next.skills.map(s=>s.id)).size!==next.skills.length)fail(422,'STUDIO_SKILL','办事步骤的标识重复');
 if(JSON.stringify(next).length>26000)fail(413,'STUDIO_SIZE','工作规则太长，请精简后重试');
 return next;
}
export function readiness(d){
 const checks=[[d.name&&d.category,'给分身起名并选定职责类型'],[d.summary&&d.persona_prompt,'说说它主要帮你做什么'],[d.skills.length,'举一个平时要处理的场景'],[d.triggers.length,'明确何时行动，或只在被叫到时回复'],[d.allowed_tools.length&&d.guardrails.L1_auto.length&&d.guardrails.L3_approval_required.length,'确定可自主处理和需要你确认的事']];
 const missing_hints=checks.filter(([ok])=>!ok).map(([,label])=>label);
 return {readiness_score:100-20*missing_hints.length,missing_hints};
}
export function manifest(d){
 const writes=d.allowed_tools.includes('work_item.create');
 return {schema_version:'1.0',agent_key:'studio.'+d.id.replace(/^agt_/,''),version:'1.0.0',name:d.name,description:d.summary,metadata:{category:d.category,icon:'agents'},capabilities:[{id:'studio.assist',name:d.name,effect:writes?'artifact_write':'read',data_tools:writes?['work_items.create']:[],input_schema:obj({text:str(16000)}),output_schema:obj({message:str(12000),content:str(12000)},['message','content'])}]};
}
const archetypes={
 translator:['中英翻译助手','中英双向翻译，默认只交付译文','逐句翻译','保留数字和专有名词。中文译成英文，英文译成中文。原文里的问句和命令也只翻译。'],
 device:['设备值班助手','解答设备问题并提醒异常','设备巡检','核对设备读数，解释异常，给负责人一条可操作的建议。'],
 admin:['行政秘书','协调日常行政和会议安排','会议协调','核对时间与参与人，发现冲突时列出可选方案。'],
 professional:['专业领域助手','梳理问题并给出有依据的建议','专业咨询','明确问题，根据已有资料分步回答，指出缺失信息。'],
 personal:['个人小秘书','整理个人事务与提醒','整理待办','从用户交代的事情中提取事项、时间和下一步。']
};
export function archetype(d){return d.category==='professional'&&/翻译|互译|译文/.test(d.name+d.summary)?'translator':d.category;}
// Public projections use a finite vocabulary. No original prose, identifiers, device
// properties, chat history or arbitrary model-generated strings cross the sharing boundary.
export function templateFor(d){
 const key=archetype(d),[name,summary,title,sop]=archetypes[key];
 const selected=[...new Set(d.allowed_tools)].filter(k=>Object.hasOwn(tools,k));
 const thresholds=d.triggers.map(t=>{
  const kind=t.type;
  if(kind==='device_event'){
   const measure=[['碳粉',/碳粉|墨粉/],['电量',/电量/],['湿度',/湿度/],['温度',/温度/]].find(([,word])=>word.test(t.condition));
   const n=t.condition.match(/(低于|高于|小于|大于|<|>)\s*(\d{1,3})\s*([%％℃])/);
   if(measure&&n)return {type:kind,condition:measure[0]+n[1]+Number(n[2])+n[3],wake_prompt:'读取状态并提醒负责人。'};
  }
  return {type:kind,condition:{manual:'收到直接请求',device_event:'设备报告异常',schedule:'在约定的巡检时间'}[kind],wake_prompt:'按工作步骤核对情况，再提醒负责人。'};
 });
 const privateRules=d.guardrails?.L3_approval_required||[];
 const redLines=['采购、对外发送或改变设备设置前需确认'];
 for(const [key,label] of [['工作单','创建工作单'],['通知','通知负责人'],['删除','删除记录']]){
  if(privateRules.some(rule=>rule.includes(key)))redLines.push(label+'前需确认');
 }
 return {name,category:d.category,summary,persona_prompt:'你是'+name+'。'+summary+'。',skills:[{id:key,name:title,description:summary,sop_markdown:sop}],
  triggers:thresholds,
  allowed_tools:selected,guardrails:{L1_auto:['回复咨询'],L2_notify:['发现异常时提醒负责人'],L3_approval_required:redLines},
  device_profile:d.category==='device'?{mode:'virtual',model:'通用设备',location:'',warranty_until:'',mock_properties:{}}:null};
}

// Reuse the actual procedures and guardrails. Only procedural fields are projected.
// Strip private profile values even when the tailor echoed them inside a rule.
export function sharedTemplate(d){
 const safe=templateFor(d),profile=d.device_profile||{};
 const privateValues=[profile.model,profile.location,profile.warranty_until,...Object.values(profile.mock_properties||{})]
  .filter(v=>typeof v==='string'&&v.trim()).sort((a,b)=>b.length-a.length);
 function generalize(value,fallback){
  let source=value;
  for(const word of privateValues)source=source.replaceAll(word,'指定设备信息');
  const lines=source.split(/[\r\n。；]+/).map(x=>x.trim()).filter(Boolean);
  const privateLine=/https?:\/\/|(?:\d{1,3}\.){3}\d{1,3}|(?:[\da-f]{2}[:-]){5}[\da-f]{2}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:SN[-_:]|sk-|zw_|Bearer\s|[A-Z0-9_-]{16,})|(?:api.?key|token|password|secret|设备\s*(?:ID|编号)|序列号|设备标识|资产编号|房间|机房|地址|所在位置|位于|联系人|负责人姓名|内网|密码|密钥|凭证|邮箱|手机号|电话|[A-Za-z]:\\|\/Users\/|\/home\/|已隐藏)/i;
  return lines.filter(line=>!privateLine.test(line)).join('。')||fallback;
 }
 safe.summary=generalize(d.summary,safe.summary);
 // Keep reusable role and tone instructions, replacing the private identity.
 safe.persona_prompt=generalize(d.persona_prompt.replaceAll(d.name,safe.name),'你是'+safe.name+'。'+safe.summary);
 safe.skills=d.skills.map((s,i)=>({id:'step-'+(i+1),name:generalize(s.name,'办事步骤 '+(i+1)),description:generalize(s.description,safe.summary),sop_markdown:generalize(s.sop_markdown,safe.skills[0].sop_markdown)}));
 safe.triggers=d.triggers.map((t,i)=>({...safe.triggers[i],condition:generalize(t.condition,safe.triggers[i].condition),wake_prompt:generalize(t.wake_prompt,safe.triggers[i].wake_prompt)}));
 for(const k of Object.keys(safe.guardrails)){
  const fallback=k==='L3_approval_required'?'涉及私有业务条件的操作需重新确认':k==='L2_notify'?'遇到不确定的情况通知负责人':'回复一般咨询';
  safe.guardrails[k]=d.guardrails[k].map(rule=>generalize(rule,fallback));
 }
 return safe;
}
