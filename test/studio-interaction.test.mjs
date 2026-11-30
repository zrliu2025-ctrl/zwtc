import test from 'node:test';
import assert from 'node:assert/strict';
import {studioUI,joinRules} from '../web/agent-studio.js';
import {blank} from '../extensions/agent-studio/blueprint.mjs';
import {formatMessageText} from '../web/chat-presentation.js';

test('定制对话单轮发送时阻止重复点击和键盘提交，显示思考状态',async()=>{
 const m={draft:{id:'draft'},note:'汇总会议纪要',revision:0,messages:[],busy:false};
 const ui={modal:m},seen=[];let finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const oldDoc=globalThis.document,oldFrame=globalThis.requestAnimationFrame;
 globalThis.document={getElementById:()=>null};globalThis.requestAnimationFrame=()=>0;
 try{
  const studio=studioUI({getState:()=>({ui}),api:(route,opts)=>{seen.push([route,opts]);return pending;},render(){}});
  const first=studio.action('studio-send',{});await studio.action('studio-send',{});
  assert.equal(seen.length,1);assert.equal(m.pendingMessage,'汇总会议纪要');assert.equal(seen[0][1].body.revision,0);
  finish({revision:1});await first;assert.equal(m.pendingMessage,null);assert.equal(m.busy,false);
 }finally{globalThis.document=oldDoc;globalThis.requestAnimationFrame=oldFrame;}
});
test('规则句末标点与安全 Markdown 的标题、行内及列表',()=>{
 assert.equal(joinRules(['查询耗材。','提醒负责人；',' 申购前确认！ ']),'查询耗材、提醒负责人、申购前确认');
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const html=formatMessageText('常规说明\n### 结果\n- **事项**\n- `<code>`\n<script>x</script>',{escape});
 assert.match(html,/<h5>结果<\/h5>/);assert.match(html,/<li><strong>事项/);assert.match(html,/<code>&lt;code&gt;<\/code>/);assert.ok(!html.includes('<script>'));
});

test('创建先设置基础信息，保存成功才切换到定制能力，返回沿用已有草稿',async()=>{
 const ui={},draft=blank('step-test'),state={draft,revision:0,messages:[],cards:[],missing_hints:[],readiness_score:0},writes=[];
 let failOnce=true;
 const studio=studioUI({
  getState:()=>({ui,S:{workspace:{id:'test'}}}),openModal:(type,props)=>{ui.modal={type,...props};},
  render(){},refresh(){},esc:String,btn:(l,a)=>'<button data-action="'+a+'">'+l+'</button>',icon:()=>'',shell:(_t,b,f)=>b+f,
  api:async(path,opts)=>{
   if(path.endsWith('/draft')){
    writes.push(opts.body);if(failOnce){failOnce=false;throw Error('暂时无法保存');}
    return {...state,draft:{...ui.modal.draft,...opts.body.patch},revision:writes.length-1,...(opts.body.sharing?{sharing:opts.body.sharing}:{})};
   }
   if(path.includes('?'))return {sessions:[],templates:[]};
   return state;
  }
 });
 await studio.open();const m=ui.modal;
 assert.equal(m.tab,'basics');assert.match(studio.paint(m),/id="studio-name"/);assert.doesNotMatch(studio.paint(m),/id="studio-note"/);
 assert.match(studio.paint(m),/谁可以使用/);assert.doesNotMatch(studio.paint(m),/id="studio-guard"/);
 m.basics={name:'翻译助手',category:'professional'};
 m.sharing={scope:'members',groups:[],member_ids:[]};m.sharingDirty=true;
 await studio.action('studio-define',{});assert.equal(m.tab,'basics');assert.match(m.error,/请选择至少一位/);assert.equal(writes.length,0);
 m.sharing.member_ids=['ada'];
 await studio.action('studio-define',{});assert.equal(m.tab,'basics');assert.equal(m.basics.name,'翻译助手');assert.ok(m.error);
 await studio.action('studio-define',{});assert.equal(m.tab,'define');assert.equal(writes[1].revision,0);
 assert.deepEqual(writes[1].sharing.member_ids,['ada']);assert.match(studio.paint(m),/id="studio-guard"/);assert.match(studio.paint(m),/id="studio-note"/);assert.doesNotMatch(studio.paint(m),/id="studio-name"/);
 m.basics={approval:'对外发送前确认'};await studio.action('studio-basics',{});assert.match(studio.paint(m),/value="翻译助手"/);assert.equal(writes.length,3);assert.deepEqual(m.draft.guardrails.L3_approval_required,['对外发送前确认']);
});
