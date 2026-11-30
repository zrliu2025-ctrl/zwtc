import test from 'node:test';
import assert from 'node:assert/strict';
import {studioUI,joinRules} from '../web/agent-studio.js';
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
