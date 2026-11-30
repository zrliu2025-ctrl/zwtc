import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineEntries,quoteExcerpt,formatMessageText} from '../web/chat-presentation.js';
import {readDrafts} from '../web/office-state.js';
import {startServer} from '../server/node.mjs';
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

test('时间分隔按上海日期和真实间隔生成，连续同一发送者才合并，不伪造未读状态',()=>{
 const at=Date.parse('2026-11-12T15:55:00Z'),entries=timelineEntries([
  {sender:'a',createdAt:at},{sender:'a',createdAt:at+60000},{sender:'b',createdAt:at+90000},{sender:'b',createdAt:at+15*60000},{sender:'b',createdAt:at+31*60000},{sender:'system',createdAt:at+32*60000},{sender:'b',createdAt:at+33*60000}
 ]);
 assert.equal(entries[0].divider.kind,'day');assert.equal(entries[1].grouped,true);assert.equal(entries[2].grouped,false);assert.equal(entries[3].divider.kind,'day');assert.equal(entries[4].divider.kind,'gap');assert.equal(entries[4].divider.label,'00:26');assert.equal(entries[6].grouped,false);
 const invalid=timelineEntries([{sender:'a',createdAt:'invalid'},{sender:'a',createdAt:at},{sender:'a',createdAt:at-1}]);assert.equal(invalid[0].divider,null);assert.equal(invalid[2].grouped,false);assert.ok(!JSON.stringify(entries).includes('未读'));
});
test('消息格式保留段落、列表、引用、代码和安全链接，用户 HTML 永不执行',()=>{
 const html=formatMessageText('**计划**\n- 第一项\n- 第二项\n\n> 引用内容\n\n`<img onerror=alert(1)>`\nhttps://example.test/path，\n```js\n<script>alert(1)</script>\n```',{escape});
 assert.match(html,/<strong>计划<\/strong>/);assert.match(html,/<ul><li>第一项/);assert.match(html,/<blockquote>引用内容/);assert.match(html,/<pre><code>&lt;script&gt;/);assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.match(html,/rel="noopener noreferrer"/);assert.match(html,/href="https:\/\/example.test\/path"/);
 assert.match(formatMessageText('- \n1. \n```\nunclosed <b>',{escape}),/&lt;b&gt;/);assert.ok(!formatMessageText('javascript:alert(1)',{escape}).includes('<a'));
 assert.equal(quoteExcerpt('一\n 二   三',3),'一 二…');assert.equal(quoteExcerpt('😀😀😀',2),'😀😀…');
 assert.equal(quoteExcerpt('**重点**\n- 一项\n> 引用 `x`'),'重点 一项 引用 x');assert.match(formatMessageText('3. 第三项\n4. 第四项',{escape}),/<ol start="3">/);
});
test('引用草稿按会话保存，损坏或超长引用不会恢复',()=>{
 const saved=readDrafts(JSON.stringify({updated_at:Date.now(),drafts:{c:'继续'},replyTargets:{c:{id:'m',sender:'me',name:'我',text:'原始消息'},bad:{id:'x',sender:'me',name:'我',text:'x'.repeat(501)}}}));assert.equal(saved.replyTargets.c.id,'m');assert.ok(!saved.replyTargets.bad);assert.equal(saved.drafts.c,'继续');
});
test('引用回复保存服务端原文，禁止跨会话/越权引用，并参与消息去重',async t=>{
 const app=await startServer({port:0,databasePath:':memory:'});t.after(()=>app.close());let cookie='';
 async function request(path,body){const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web','Content-Type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;return {status:r.status,value:await r.json()};}
 const signed=await request('/api/auth/register',{email:'reply-review@example.test',name:'引用联调',password:'Reply-local-test-2026!'});assert.equal(signed.status,200);const boot=(await request('/api/bootstrap')).value,cid=boot.conversations[0].id,wid=boot.workspace.id;
 const source=await request(`/api/conversations/${cid}/messages`,{text:'这是由服务端保存的原消息',client_id:'source'}),second=await request(`/api/conversations/${cid}/messages`,{text:'另一条原消息',client_id:'second'});
 const payload={text:'收到，继续推进',client_id:'reply-once',reply_to:source.value.message_id,quote_text:'不可信的伪造引用'};const sent=await request(`/api/conversations/${cid}/messages`,payload);assert.equal(sent.status,201);assert.equal((await request(`/api/conversations/${cid}/messages`,payload)).value.deduplicated,true);assert.equal((await request(`/api/conversations/${cid}/messages`,{...payload,reply_to:second.value.message_id})).status,409);
 const messages=(await request('/api/bootstrap')).value.conversations.find(c=>c.id===cid).messages,reply=messages.find(m=>m.id===sent.value.message_id).metadata.reply_to;assert.equal(reply.id,source.value.message_id);assert.equal(reply.text,'这是由服务端保存的原消息');assert.equal(reply.sender_id,boot.user.id);
 const other=(await request('/api/conversations',{workspace_id:wid,name:'另一个群聊',members:[]})).value.id;assert.equal((await request(`/api/conversations/${other}/messages`,{text:'跨群引用',client_id:'cross',reply_to:source.value.message_id})).status,400);assert.equal((await request(`/api/conversations/${cid}/messages`,{text:'非法引用',client_id:'invalid',reply_to:{id:source.value.message_id}})).status,400);
 await request('/api/auth/logout',{});assert.equal((await request(`/api/conversations/${cid}/messages`,{text:'越权',client_id:'denied',reply_to:source.value.message_id})).status,401);
});
