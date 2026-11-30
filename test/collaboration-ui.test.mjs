import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCollaborationLinks} from '../web/collaboration-ui.js';
import {draftFromManifest,manifestFromDraft} from '../web/agent-form.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=()=>'<svg></svg>';
test('协作结果可打开群聊与子任务，状态有区分，长任务列表默认折叠且文本转义',()=>{
 const output={collaboration:{conversations:[{id:'group-one',name:'<script>bad</script>'}],children:Array.from({length:8},(_,i)=>({id:'child-'+i,title:'任务 '+i,status:i===0?'failed':i===1?'waiting_approval':'completed'}))}};
 const html=renderCollaborationLinks(output,{esc,icon,id:'parent'});assert.ok(html.includes('data-action="chat" data-id="group-one"'));assert.ok(html.includes('data-action="task" data-id="child-0"'));assert.ok(html.includes('collaboration-state error'));assert.ok(html.includes('待审批'));assert.ok(html.includes('<details id="collaboration-more-parent">'));assert.ok(html.includes('还有 4 个执行任务'));assert.ok(!html.includes('<script>'));assert.equal(renderCollaborationLinks({},{esc,icon}),'');
});
test('可表示的 Agent 表单往返保留平台操作声明，不把写入能力偷偷变成只读',()=>{
 const schema={type:'object',properties:{text:{type:'string',title:'text'}},required:['text'],additionalProperties:false};
 const manifest={schema_version:'1.0',agent_key:'fixture.collaboration',name:'协作助手',description:'test',version:'1.0.0',metadata:{category:'personal'},capabilities:[{id:'collaboration.run',name:'执行',description:'',effect:'artifact_write',platform_actions:['conversation.create'],input_schema:schema,output_schema:schema}]};
 const draft=draftFromManifest(manifest);assert.ok(draft);assert.deepEqual(manifestFromDraft(draft).capabilities[0].platform_actions,['conversation.create']);draft.capabilities[0].effect='read';assert.throws(()=>manifestFromDraft(draft),/写入类型/);
});
