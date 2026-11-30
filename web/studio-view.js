import {customizationControls} from './studio-customization.js';
import {audienceLabel,memberPicker} from './agent-audience.js';
import {formatMessageText} from './chat-presentation.js';

const categories={professional:'专业助手',admin:'行政助手',personal:'个人助手',device:'设备助手'};
const art={professional:'agent-model',admin:'user-admin',personal:'agent-assistant',device:'agent-device'};
const picture=(name,cls='')=>`<img class="${cls}" src="/brand/system-icons/${name}@2x.png" alt="">`;
export function joinRules(values){return values.map(item=>item.trim().replace(/[。．.!！?？、，,;；：:]+$/u,'')).filter(Boolean).join('、');}

export function studioView({esc,btn,icon,shell}){
 const button=(label,key,attrs='',primary=false)=>btn(label,'studio-'+key,attrs,primary);
 const off=m=>m.busy?'disabled':'';
 const controlsUI=customizationControls({esc,icon});
 const rich=text=>formatMessageText(text,{escape:esc});
 const cleanHistory=text=>text.replace(/裁缝工坊|裁缝工厂/g,'Agent 定制').replace(/裁缝小智/g,'小智').replace(/试衣间/g,'测试区').replace(/穿同款/g,'使用模板').replace(/改衣服/g,'编辑配置');
 function basics(m,state){
  const d=m.draft,b=m.basics||{};
  return `<section class="studio-sheet studio-basics" aria-label="Agent 基础信息"><fieldset ${off(m)}><legend>身份信息</legend>
   <label>Agent 名称<input data-basic="name" id="studio-name" maxlength="32" placeholder="例如：实验室翻译助手" value="${esc(b.name??d.name)}"></label>
   <label>类型<select data-basic="category" id="studio-category"><option value="" ${(b.category??d.category)?'disabled':''}>由小智协助选择</option>${Object.entries(categories).map(([k,v])=>`<option value="${k}" ${(b.category??d.category)===k?'selected':''}>${v}</option>`).join('')}</select></label>
  </fieldset><fieldset class="studio-audience" ${off(m)}><legend>谁可以使用</legend>
   ${[['private','lock','个人使用'],['team','globe','当前频道的所有成员'],['members','group','仅共享给选中的成员'],...(m.sharing.scope==='groups'?[['groups','group','已授权的群聊']]:[])].map(([scope,art,description])=>`<label class="studio-audience-option"><input type="radio" id="studio-scope-${scope}" name="studio-scope" data-studio-scope="true" value="${scope}" ${m.sharing.scope===scope?'checked':''}><span>${icon(art)}<strong>${audienceLabel(scope)}</strong><small>${description}</small></span></label>`).join('')}
  </fieldset>${m.sharing.scope==='members'?memberPicker(state,m.sharing.member_ids,esc,m.busy):''}</section>`;
 }
 function suggestions(options,busy){
  return `<div class="studio-suggestions">${options.map(text=>`<button type="button" class="studio-suggestion" data-action="studio-example" data-text="${esc(text)}" ${busy?'disabled':''}>${esc(text)}</button>`).join('')}</div>`;
 }
 function turn(msg){
  const mine=msg.role==='user';
  const files=(msg.references||[]).map(r=>`<span class="studio-sent-file">${icon('clip')}${esc(r.name)}</span>`).join('');
  return `<div class="studio-line ${mine?'mine':''}"><small class="visually-hidden">${mine?'我':'小智'}</small><div class="message-content">${mine?esc(msg.content):rich(cleanHistory(msg.content))}${files}</div></div>`;
 }
 function chat(m){
  const name=m.draft.name,last=m.messages.at(-1),card=last?.card_id&&m.cards.find(c=>c.id===last.card_id);
  const starters=['添加中英翻译','添加会议纪要'];
  const greeting=`<div class="studio-opening"><h3>你想让${name?'「'+esc(name)+'」':'这个 Agent'}帮你做什么？</h3><p>告诉我一件具体的事，或选一张能力卡，我们一起细化。</p>${suggestions(starters,m.busy)}</div>`;
  const refs=m.references||[];
  const chips=refs.map((r,i)=>`<button class="studio-reference" data-action="studio-remove-reference" data-index="${i}" aria-label="移除参考资料 ${esc(r.name)}" ${off(m)}>${icon('clip')}<span>${esc(r.name)}</span>${icon('x')}</button>`).join('');
  const quote=m.refineCase?`<button class="studio-reference" data-action="studio-unquote" aria-label="移除测试引用" ${off(m)}>${icon('reply')}<span>${esc(m.refineCase)}</span>${icon('x')}</button>`:'';
  return `<section class="studio-chat" aria-label="与小智定制能力">
   <header class="studio-chat-head"><img src="/brand/zhiwu-assistant.png" alt=""><div><h3>小智</h3><p>${name?'正在定制 · '+esc(name):'和你一起定制能力'}</p></div></header>
   ${controlsUI.behavior(m)}<div class="studio-transcript" id="studio-transcript" role="log" aria-label="定制对话">
    ${m.messages.length?m.messages.map(turn).join(''):greeting}
    ${card&&!m.pendingMessage?controlsUI.followup(m,card):''}${controlsUI.combination(m)}
    ${m.pendingMessage?turn({role:'user',content:m.pendingMessage,references:refs})+'<div class="studio-thinking" role="status"><i></i>小智正在整理…</div>':''}
   ${m.customIntent?'<div class="studio-line"><div class="message-content">我们来加一项新能力。它会收到什么，又要帮你交付什么？可以举一个例子。</div></div>':''}${controlsUI.preview(m)}</div>
   <div class="studio-compose">${chips||quote||m.customIntent?`<div class="studio-references">${m.customIntent?`<button class="studio-reference" data-action="studio-cancel-custom" aria-label="取消定制新能力">新能力 ${icon('x')}</button>`:''}${quote}${chips}</div>`:''}
    <div class="studio-entry"><label class="studio-file" title="添加参考资料（TXT、MD、PDF）">${icon('clip')}<input id="studio-file" type="file" accept=".txt,.md,.pdf" aria-label="添加参考资料" ${off(m)}></label>
     <textarea id="studio-note" rows="1" data-studio="note" maxlength="10000" aria-label="给小智发消息" placeholder="给小智发消息…" ${off(m)}>${esc(m.note||'')}</textarea>
     ${m.draft.skills.length?`<button type="button" class="studio-preview-button" data-action="studio-preview" title="用当前配置跑一个模拟例子" ${off(m)}>${icon('play')}试一句</button>`:''}
     <button type="button" id="studio-send" class="studio-send" data-action="studio-send" aria-label="发送消息" title="发送消息（Enter）" ${m.busy||(!m.note?.trim()&&!refs.length)?'disabled':''}>${icon('arrow')}</button>
    </div>
   </div></section>`;
 }
 function library(m){
  const selected=new Set(m.draft.skills.map(s=>s.id)),bundle=m.designer?.bundle;
  const pack=bundle&&!bundle.ids.every(id=>selected.has('catalog.'+id))?`<button type="button" class="studio-pack" data-action="studio-adjust" data-kind="bundle" ${off(m)}>${icon('spark')}<span>${esc(bundle.name)}</span><b>一键添加</b></button>`:'';
  return `<aside class="studio-catalog" aria-label="能力卡片库"><header><h3>能力卡片库</h3><span>${m.cards.filter(c=>selected.has('catalog.'+c.id)).length} 已选</span></header><p>点选后，和小智商量具体做法。</p>${pack}<div class="studio-card-list">${m.cards.map(c=>{
   const on=selected.has('catalog.'+c.id);
   return `<article class="studio-card-unit" data-selected="${on}"><button type="button" draggable="${!m.busy}" data-action="studio-card" id="studio-card-${esc(c.id)}" data-id="${esc(c.id)}" class="studio-ability" aria-pressed="${on}" aria-label="${esc(c.name)}" ${off(m)}>${picture(c.icon)}<span><strong>${esc(c.name)}</strong><small>${esc(c.description)}</small></span><i aria-hidden="true">${icon(on?'check':'plus')}</i></button>${on?`<button type="button" class="studio-tune" data-action="studio-tune" data-id="${esc(c.id)}" aria-expanded="${m.tuning===c.id}" ${off(m)}>细调 ${icon('chevron')}</button>${m.tuning===c.id?`<div class="studio-card-fields">${controlsUI.fields(m,c.id)}</div>`:''}`:''}</article>`;
  }).join('')}<button type="button" class="studio-custom" data-action="studio-custom" ${off(m)}>${icon('plus')} 定制新能力</button></div></aside>`;
 }
 function identity(m,state){
  const d=m.draft,rules={L1_auto:'可以直接做',L2_notify:'做完告诉我',L3_approval_required:'先问过我'};
  const config=Object.fromEntries(Object.entries(d).filter(([k,v])=>!['id','status','is_shared_template','catalog_grants'].includes(k)&&v!==''&&v!==null));
  const tones=['简洁','严谨','耐心','正式','友好'].filter(v=>d.persona_prompt.includes(v)).slice(0,3);
  return `<div class="studio-sheet"><div class="studio-id-head">${picture(art[d.category]||'agent-assistant')}<div><small>Agent 身份卡</small><h3>${esc(d.name||'待命名 Agent')}</h3><span>${esc([categories[d.category],...tones].filter(Boolean).join(' · '))}</span></div></div><p class="studio-summary">${esc(d.summary||'在定制对话中描述 Agent 的职责。')}</p>
  <div class="studio-facts"><section><h4>工作能力</h4>${d.skills.map(s=>`<details><summary>${esc(s.name)}</summary><p>${esc(s.description)}</p><p>${esc(s.sop_markdown)}</p></details>`).join('')||'<p>待添加能力</p>'}<h4>可调用工具</h4><p>${esc(d.allowed_tools.map(t=>m.tool_labels[t]||t).join('、')||'待选择')}</p><h4>触发时机</h4>${d.triggers.map(t=>`<p>${esc(t.condition)} · ${esc(t.wake_prompt)}</p>`).join('')||'<p>待确认</p>'}</section>
  <section><h4>和它约好的做事方式</h4>${Object.entries(rules).filter(([k])=>d.guardrails[k].length).map(([k,v])=>`<div class="studio-rule"><b class="${k}">${v}</b><p>${esc(joinRules(d.guardrails[k]))}</p></div>`).join('')||'<p>待确认</p>'}<h4>谁可以使用</h4><p>${esc(audienceLabel(m.sharing.scope))}${m.sharing.scope==='members'?' · '+esc(m.sharing.member_ids.map(id=>state.users.find(u=>u.id===id)?.name||'频道成员').join('、')):''}</p><label class="studio-check"><input type="checkbox" data-studio="share" ${m.share?'checked':''}>脱敏共享到频道模板库</label></section></div>
  <details id="studio-advanced" class="studio-advanced"><summary>高级配置</summary><textarea id="studio-config" data-studio="advanced" aria-label="底层工作规则">${esc(m.advanced??JSON.stringify(config,null,2))}</textarea>${button('保存配置','patch',off(m))}</details></div>`;
 }
 function testing(m){
  const r=m.result;
  return `<div class="studio-sheet studio-testing"><div class="studio-test-heading">${picture(art[m.draft.category]||'agent-model')}<div><h3>测试 ${esc(m.draft.name)}</h3><p>试一次实际请求，设备和外部动作会被模拟。</p></div></div><h4>场景用例</h4><div class="studio-cases">${m.cases.map((c,i)=>button(esc(c.label),'case',`data-index="${i}" ${off(m)}`)).join('')||button('生成测试用例','cases',off(m))}</div>
  <label for="studio-test">自定义测试</label><div class="studio-test-input"><textarea id="studio-test" data-studio="test" maxlength="4000" placeholder="输入一条请求或待处理的原文…">${esc(m.test||'')}</textarea>${button('运行测试','run',off(m))}</div>
  ${r?`<section class="studio-result" aria-live="polite"><h4>${r.status==='approval_required'?'需要人工审批':r.status==='denied'?'已拦截越权操作':'本次回复'}</h4><div class="message-content">${rich(r.reply)}</div>${r.status==='approval_required'?button('查看模拟审批','review'):''}<details id="studio-trace"><summary>执行轨迹</summary><p>加载能力 · ${r.loaded_skills.map(esc).join('、')||'无'}</p>${r.triggered_condition?`<p>触发条件 · ${esc(r.triggered_condition)}</p>`:''}${r.tool_calls.map(a=>`<p>${esc(a.tool)} · ${esc(({held:'已拦截',simulated:'模拟执行',denied:'未授权'})[a.status]||a.status)}</p>`).join('')}${r.triggered_guardrail?`<p>权限 · ${esc(r.triggered_guardrail.rule)}</p>`:''}${Object.keys(r.simulated_device_state||{}).length?`<pre>${esc(JSON.stringify(r.simulated_device_state,null,2))}</pre>`:''}</details>${button('引用这次测试，和小智调整','refine')}</section>`:''}</div>`;
 }
 function paint(m,serviceEnabled,state={}){
  if(m.published)return shell('Agent 已发布',`<div class="studio-success">${picture(art[m.draft.category]||'agent-model')}<h3>${esc(m.draft.name)}</h3><p>使用范围：${audienceLabel(m.sharing.scope)}。${m.shared?' 脱敏模板已加入频道模板库。':''}</p></div>`,button('高级连接器','connections',`data-id="${esc(m.publishedId)}"`)+btn('加入群聊','join-agent',`data-id="${esc(m.publishedId)}"`)+btn('开始对话','dm-agent',`data-id="${esc(m.publishedId)}"`,true));
  const title=m.editing_agent_id?'编辑 Agent':'创建 Agent';
  if(!m.draft)return shell(title,`<p role="status">${esc(m.error||'正在打开草稿…')}</p>`,m.error?btn('重试','connect-agent'):'');
  const ready=m.readiness_score===100,tested=m.tested_revision===m.revision,step=m.tab||'basics';
  const stages=[['basics','基础信息'],['define','定制能力'],['identity','确认身份卡'],['fit','测试与发布']];
  const stageNav=stages.map(([k,v],i)=>`<button data-action="studio-${k}" ${step===k?'aria-current="step"':''} ${m.busy||k==='fit'&&(!ready||!m.reviewed)?'disabled':''}><span>${i+1}</span>${v}</button>`).join('');
  const libraryMenu=step!=='basics'?'':`<details id="studio-library"><summary>其他创建方式</summary><div>${button('新建一个 Agent','new')}${m.sessions.filter(s=>s.id!==m.draft.id).map(s=>button('继续编辑 · '+esc(s.name||'未命名 Agent'),'resume',`data-id="${esc(s.id)}"`)).join('')}${m.templates.map(s=>button('用作起点 · '+esc(s.name),'clone',`data-id="${esc(s.id)}"`)).join('')}</div></details>`;
  const steps=`<div class="studio-stepbar"><nav aria-label="创建步骤">${stageNav}</nav>${libraryMenu}</div>`;
  const mobile=`<div class="studio-mobile-tabs">${['chat','cards'].map((p,i)=>button(i?'能力卡片库':'与小智对话','pane',`data-pane="${p}" aria-pressed="${(m.pane||'chat')===p}"`)).join('')}</div>`;
  const body=steps+(step==='basics'?basics(m,state):step==='define'?mobile+`<div class="studio-grid" data-pane="${m.pane||'chat'}">${chat(m)}${library(m)}</div>`:step==='identity'?identity(m,state):testing(m))+
   (m.approval?`<div class="studio-approval" role="alertdialog" aria-label="模拟审批"><strong>模拟审批</strong><p>${esc(m.result.triggered_guardrail.rule)}</p>${button('模拟拒绝','dismiss-review')}${button('模拟同意','accept-review')}</div>`:'')+
   (m.error?`<p role="alert" class="studio-error">${esc(m.error)}</p>`:'');
  const status=m.busy?m.progress||'正在保存…':step==='fit'?tested?'当前版本已测试，可发布':'完成一次测试后即可发布':step==='identity'&&!ready?m.missing_hints[0]:(m.basics||m.sharingDirty?'草稿待保存':'更改已保存');
  const controls=step==='basics'?button('保存草稿','save-basics',off(m))+button('下一步：定制能力 '+icon('right'),'define',off(m),true):step==='define'?button('返回基础信息','basics',off(m))+button('查看身份卡 '+icon('right'),'identity',off(m),true):step==='identity'?button('返回定制','define',off(m))+button('开始测试 '+icon('right'),'fit',off(m)||(!ready?'disabled':''),true):button('返回身份卡','identity',off(m))+button('发布 Agent','publish',off(m)||(!tested?'disabled':''),true);
  const service=serviceEnabled&&step==='basics'?btn(icon('link')+'接入已有服务','service-open'):'';
  return shell(title,body,`<span class="studio-status" role="status">${m.mock_mode?'离线演练 · ':''}${esc(status)}</span>${controls}`,true,'studio-modal',service);
 }
 return paint;
}
