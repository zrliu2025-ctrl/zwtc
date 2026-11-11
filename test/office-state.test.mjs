import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeById,taskQuery,readDrafts,validationMessage} from '../web/office-state.js';
test('历史窗口合并按 ID 去重并接受服务端更新，不丢失更早消息',()=>{assert.deepEqual(mergeById([{id:'a',n:1},{id:'b',n:1}],[{id:'b',n:2},{id:'c',n:3}]),[{id:'a',n:1},{id:'b',n:2},{id:'c',n:3}]);});
test('任务页查询完整传递所有筛选项，并正确编码中文与游标',()=>{const q=new URLSearchParams(taskQuery({taskFilter:'waiting',taskSearch:'文档 & 检查',taskChatFilter:'group-1',taskMine:true,taskSort:'created'},'ws-1','cursor+/='));assert.equal(q.get('q'),'文档 & 检查');assert.equal(q.get('cursor'),'cursor+/=');assert.equal(q.get('mine'),'1');assert.equal(q.get('limit'),'40');assert.equal(q.get('sort'),'created');});
test('草稿恢复限制期限、类型和长度，保留空草稿与显式成员引用',()=>{const now=Date.now(),value=JSON.stringify({updated_at:now,drafts:{a:'文档草稿',b:'',c:4,d:'x'.repeat(16001)},humanMentions:{a:['user-1']}});assert.deepEqual(readDrafts(value,now).drafts,{a:'文档草稿',b:''});assert.equal(readDrafts(value,now+8*86400000),null);assert.equal(readDrafts('malformed'),null);});

test('参数校验将缺失字段和类型错误转换为可读提示',()=>{assert.equal(validationMessage([{location:'#',message:'Instance does not have required property "text".'}]),'请填写「text」');assert.equal(validationMessage([{location:'#/amount',message:'Expected number'}]),'「amount」格式不符合能力要求');});
