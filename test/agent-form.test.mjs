import test from 'node:test';
import assert from 'node:assert/strict';
import {newAgentDraft,newCapability,buildAgentManifest,manifestFromDraft,draftFromManifest} from '../web/agent-form.js';
import {normalizeManifest,validate} from '../core/contracts.mjs';
import {referenceAgents} from '../extensions/reference-agents.mjs';

const draft=()=>{const d=newAgentDraft();d.name='办公助理';d.key='office.assistant';d.capabilities[0].name='整理事项';return d;};
test('表单生成可注册的多能力清单，输入和输出按 Schema 校验',()=>{
 const d=draft();d.capabilities.push({...newCapability(2),name:'统计内容'});
 const m=normalizeManifest(buildAgentManifest(d));assert.equal(m.capabilities.length,2);
 assert.equal(m.capabilities[0].input_schema.properties.text.type,'string');
 validate(m.capabilities[0].input_schema,{text:'待办事项'});assert.throws(()=>validate(m.capabilities[0].input_schema,{text:5}));
 validate(m.capabilities[0].output_schema,{content:'已完成'});assert.throws(()=>validate(m.capabilities[0].output_schema,{}));
});
test('可选值、数字、必填项和文本列表可以通过表单配置',()=>{
 const d=draft();d.capabilities[0].input=[{key:'kind',label:'类型',type:'string',required:true,description:'选择类型',choices:'工作\n个人\n工作'},{key:'count',label:'数量',type:'integer',required:false,description:'',choices:''},{key:'items',label:'清单',type:'array',required:false,description:'',choices:''}];
 const schema=normalizeManifest(buildAgentManifest(d)).capabilities[0].input_schema;
 validate(schema,{kind:'工作',items:['一','二']});assert.throws(()=>validate(schema,{kind:'未知'}));assert.throws(()=>validate(schema,{kind:'工作',count:1.5}));
 assert.deepEqual(schema.required,['kind']);assert.deepEqual(schema.properties.kind.enum,['工作','个人']);
});
test('重复能力、重复参数和不合法名称不会生成清单',()=>{
 const d=draft();d.capabilities.push({...newCapability(),name:'另一项'});assert.throws(()=>buildAgentManifest(d),/能力标识不能重复/);
 d.capabilities.pop();d.capabilities[0].input.push({...d.capabilities[0].input[0]});assert.throws(()=>buildAgentManifest(d),/参数标识不能重复/);
 d.capabilities[0].input.pop();d.name='@错误';assert.throws(()=>buildAgentManifest(d),/Agent 名称/);
});
test('参考 Agent 可用表单编辑，发布时保留身份和图标元数据',()=>{
 for(const ref of referenceAgents){const d=draftFromManifest(ref.manifest);assert.ok(d,ref.manifest.name);d.version='1.0.1';const updated=normalizeManifest(manifestFromDraft(d));assert.equal(updated.agent_key,ref.manifest.agent_key);assert.deepEqual(updated.metadata,ref.manifest.metadata);assert.equal(updated.capabilities.length,ref.manifest.capabilities.length);}
});
test('复杂 Schema 不转换为可能丢失约束的表单',()=>{
 const m=buildAgentManifest(draft());m.capabilities[0].input_schema.properties.text.pattern='^ok';assert.equal(draftFromManifest(m),null);
 delete m.capabilities[0].input_schema.properties.text.pattern;m.capabilities[0].input_schema.properties.text.maxLength=80;assert.equal(draftFromManifest(m),null);
});
