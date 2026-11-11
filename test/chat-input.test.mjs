import test from 'node:test';
import assert from 'node:assert/strict';
import {findAgentMentions,withoutAgentMentions} from '../web/chat-input.js';

const agents=[{id:'text',name:'文本'},{id:'summary',name:'文本 助手'},{id:'list',name:'清单整理助手'}];
test('@ 调用识别完整名称，优先匹配带空格的较长名称',()=>{
 const matches=findAgentMentions('@文本 助手 整理资料，然后 @清单整理助手。',agents);
 assert.deepEqual(matches.map(m=>m.agent.id),['summary','list']);
 assert.equal(withoutAgentMentions('@文本 助手 整理资料，然后 @清单整理助手。',agents),'整理资料，然后 。');
});
test('邮箱和相似前缀不应触发 Agent 任务',()=>{
 assert.equal(findAgentMentions('team@文本.com @文本分析 不应调用',agents).length,0);
 assert.equal(findAgentMentions('普通消息里没有调用',agents).length,0);
});
test('删除调用只移除选中的 Agent，保留其他调用和多行任务内容',()=>{
 const text='@文本 助手 @清单整理助手 请处理：\n第一项\n第二项';
 const cleaned=withoutAgentMentions(text,[agents[1]]);
 assert.equal(cleaned,'@清单整理助手 请处理：\n第一项\n第二项');
 assert.deepEqual(findAgentMentions(cleaned,agents).map(m=>m.agent.id),['list']);
});
test('可用中文标点结束调用，保留重复调用的位置用于一致高亮',()=>{
 const text='@清单整理助手，整理资料。 @清单整理助手';
 assert.equal(findAgentMentions(text,agents).length,2);
 assert.equal(withoutAgentMentions(text,agents),'，整理资料。');
});
test('移除短名称的调用时，不破坏名称以其开头的另一个 Agent',()=>{
 assert.equal(withoutAgentMentions('@文本 助手 @文本 请协作',[agents[0]],agents),'@文本 助手  请协作');
});
