import test from 'node:test';
import assert from 'node:assert/strict';
import {renderOfficeTeamLinks} from '../web/office-team-ui.js';
import {draftFromManifest,manifestFromDraft} from '../web/agent-form.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
test('办公成果与引用复用真实文件、工作单和原消息入口，引用默认折叠且内容转义',()=>{
 const output={sources:[{kind:'message',message_id:'m1',conversation_id:'g1',quote:'<script>bad</script>'},{kind:'file',file_id:'f1',name:'资料',version:2}],artifacts:[{id:'f2',name:'方案.md'}],work_items:[{id:'w1',title:'项目',status:'open'}],action_items:[{title:'确认负责人'}],scope:'当前群'};
 const html=renderOfficeTeamLinks(output,{esc,icon:()=>'<svg/>',id:'task1'});assert.match(html,/data-action="office-file" data-id="f2"/);assert.match(html,/data-action="office-work" data-id="w1"/);assert.match(html,/data-kind="message" data-chat="g1"/);assert.match(html,/<details id="office-sources-task1"/);assert.match(html,/待开始/);assert.ok(!html.includes('<script>'));assert.equal(renderOfficeTeamLinks({},{esc,icon:()=>''}),'');
 assert.doesNotThrow(()=>renderOfficeTeamLinks({sources:[null],artifacts:{bad:true},work_items:'wrong',action_items:[null]},{esc,icon:()=>'',id:'safe'}));
});
test('表单往返保留数据工具声明，不能把带写入工具的能力改成只读',()=>{
 const schema={type:'object',properties:{text:{type:'string',title:'text'}},required:['text'],additionalProperties:false},manifest={schema_version:'1.0',agent_key:'fixture.office-tool',name:'工具 Agent',version:'1.0.0',description:'',metadata:{category:'business'},capabilities:[{id:'run',name:'生成',description:'',effect:'artifact_write',data_tools:['files.create'],input_schema:schema,output_schema:schema}]};
 const draft=draftFromManifest(manifest);assert.ok(draft);assert.deepEqual(manifestFromDraft(draft).capabilities[0].data_tools,['files.create']);draft.capabilities[0].effect='read';assert.throws(()=>manifestFromDraft(draft),/执行类型/);
});
