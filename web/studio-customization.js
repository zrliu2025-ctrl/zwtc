export function toneExample(v){
 const lead=v.format==='分点列出'?'• ':v.format==='段落小标题'?'工作小结 · ':'';
 const text=v.tone==='自然亲切'?'整理好啦，给你看看重点。':v.tone==='专业严谨'?'本次工作的要点已汇总。':'已整理本次工作的重点。';
 return lead+text+(v.length==='详细'?' 接下来逐项说明依据和待办。':'');
}
export function customizationControls({esc,icon}){
 const data=(key,value)=>`data-${key}="${esc(value)}"`;
 function choice(m,kind,id,key,value,label,selected=false){
  return `<button type="button" data-action="studio-adjust" ${data('kind',kind)} ${data('id',id)} ${data('key',key)} ${data('value',value)} aria-pressed="${selected}" ${m.busy?'disabled':''}>${esc(label)}</button>`;
 }
 function fields(m,id){
  return (m.designer?.controls[id]||[]).map(f=>`<div class="studio-knob"><strong>${esc(f.label)}</strong><div class="studio-options">${f.choices.map(v=>choice(m,'option',id,f.key,v,v,f.value===v)).join('')}</div></div>`).join('');
 }
 function followup(m,card){
  const next=m.designer?.controls[card.id]?.find(f=>!f.value);
  if(!next)return '';
  return `<div class="studio-inline-options"><small>${esc(next.label)}</small><div class="studio-options">${next.choices.map(v=>choice(m,'option',card.id,next.key,v,v)).join('')}</div></div>`;
 }
 function combination(m){
  if(!m.designer?.can_link||m.designer.linked)return '';
  // Offer again if a participating card is re-added after an earlier decision.
  const last=m.messages.findLast(msg=>msg.workflow_choice||['device','work','notify'].includes(msg.card_id));
  if(last?.workflow_choice==='independent')return '';
  return `<div class="studio-combo"><strong>要把设备报修串起来吗？</strong><p>收到故障 → 核对设备 → 会话提醒 → 创建工作单</p><div class="studio-options">${choice(m,'link','','','linked','串成流程')}${choice(m,'link','','','independent','分别使用')}</div></div>`;
 }
 function draftGuardSummary(rules){
  if(rules.some(r=>r.startsWith('创建工作单时，预算超 300 元')))return '超 300 元确认';
  if(rules.some(r=>r==='创建工作单：先问过我'))return '建单先确认';
  return rules.length+' 条约定';
 }
 function behavior(m){
  if(!m.draft.skills.length)return '';
  const panel=m.panel,ds=m.designer||{guards:[],controls:{},guard_modes:[]},triggers=m.draft.triggers;
  const toggle=(key,label,value)=>`<button type="button" data-action="studio-panel" data-panel="${key}" class="${Date.now()-m.changedAt<650&&m.recentChanges?.includes(key)?'studio-node-updated':''}" title="${esc(value)}" aria-expanded="${panel===key}" ${m.busy?'disabled':''}><small>${label}</small><span>${esc(value)}</span></button>`;
  const trigger=triggers.length===1?triggers[0].condition:triggers.length?triggers.length+' 种时机':'待约定';
  const guardSummary=draftGuardSummary(m.draft.guardrails.L3_approval_required);
  const format=ds.controls.translate?.find(f=>f.key==='format')?.value||ds.controls.style?.find(f=>f.key==='format')?.value;
  let content='';
  if(panel==='wake'){
   content=`<strong>什么时候开始工作？</strong><div class="studio-options">${[['manual','收到请求时'],...(ds.controls.device?[['event','设备上报异常时']]:[]),['hourly','每小时']].map(([v,label])=>choice(m,'wake','','',v,label)).join('')}</div><small>定时或设备事件需在发布后接入相应的自动化。</small>`;
  }else if(panel==='guard'){
   content=`<strong>这些动作，要先问你吗？</strong>${ds.guards.map(g=>`<div class="studio-knob"><span>${esc(g.label)}</span><div class="studio-options">${ds.guard_modes.map(v=>choice(m,'guard',g.tool,'',v,v,g.mode===v)).join('')}</div></div>`).join('')}<small>采购、外发和更改设备仍须确认。</small>`;
  }else if(panel==='style'){
   const sliders=(ds.controls.style||[]).map(f=>{
    const index=Math.max(0,f.value?f.choices.indexOf(f.value):1);
    return `<label class="studio-slider"><span>${esc(f.label)}<output>${esc(f.value||'由小智决定')}</output></span><input type="range" id="studio-style-${esc(f.key)}" data-style-slider="${esc(f.key)}" aria-label="${esc(f.label)}" aria-valuetext="${esc(f.value||'由小智决定')}" min="0" max="${f.choices.length-1}" step="1" value="${index}" ${m.busy?'disabled':''}><small>${esc(f.choices[0])}<span>${esc(f.choices.at(-1))}</span></small></label>`;
   }).join('');
   const values=Object.fromEntries((ds.controls.style||[]).map(f=>[f.key,f.value]));
   content=`<strong>平时怎样回复你？</strong>${sliders}<p class="studio-tone-example">措辞示例 · ${esc(toneExample(values))}</p>`;
  }else if(panel==='skills'){
   content=`<strong>已添加的能力</strong><p>${esc(m.draft.skills.map(s=>s.name).join('、'))}</p>${ds.linked?`<div class="studio-options">${choice(m,'link','','','independent','拆开组合')}</div>`:''}`;
  }
  return `<div class="studio-behavior"><div class="studio-chain" aria-label="工作方式">${toggle('wake','何时开始',trigger)}<i>›</i>${toggle('skills','做什么',ds.linked?'设备报修流程':m.draft.skills.length+' 项能力')}<i>›</i>${toggle('guard','先问我',guardSummary)}<i>›</i>${toggle('style','怎样回复',format||'语气与格式')}</div>${content?`<section class="studio-chain-pop"><button class="studio-pop-close" data-action="studio-panel" data-panel="" aria-label="收起设置">${icon('x')}</button>${content}</section>`:''}</div>`;
 }
 function preview(m){
  if(!m.preview&&!m.previewBusy)return '';
  const result=m.preview;
  return `<section class="studio-mini" aria-label="本页试用"><header><strong>试一句</strong><small>模拟运行</small></header><p class="studio-mini-input">${esc(m.previewInput||'')}</p>${m.previewBusy?'<p role="status">正在试用当前能力…</p>':`<div class="message-content">${esc(result.reply)}</div>${result.status==='approval_required'?'<small>已停在确认环节</small>':''}${result.tool_calls?.length?`<small>${esc(result.tool_calls.map(t=>m.tool_labels[t.tool]||t.tool).join(' → '))}</small>`:''}<div class="studio-options"><button data-action="studio-feedback" data-value="tone" ${m.busy?'disabled':''}>语气柔和些</button><button data-action="studio-feedback" data-value="length" ${m.busy?'disabled':''}>再精简些</button><button data-action="studio-preview-done" ${m.busy?'disabled':''}>${icon('check')} 效果满意</button></div>`}</section>`;
 }
 return {choice,fields,followup,combination,behavior,preview};
}
