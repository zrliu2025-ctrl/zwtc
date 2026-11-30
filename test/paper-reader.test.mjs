import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {startServer} from '../server/node.mjs';
import {AgentClient} from '../sdk/agent.mjs';
import {paperReaderManifest} from '../extensions/paper-reader/manifest.mjs';
import {readingKeys,checkEvidence,createPaperReader} from '../extensions/paper-reader/reader.mjs';
import {publicPdf,resolvePaper} from '../extensions/paper-reader/sources.mjs';

test('论文标识只解析到规范公开来源，附件优先，歧义标题与非 PDF 不猜',async()=>{
 assert.equal(publicPdf('https://arxiv.org/abs/1706.03762v7'),'https://arxiv.org/pdf/1706.03762v7');
 assert.equal(publicPdf('doi:10.48550/arXiv.1706.03762'),'https://arxiv.org/pdf/1706.03762');
 assert.equal(publicPdf('https://aclanthology.org/2020.acl-main.1/'),'https://aclanthology.org/2020.acl-main.1.pdf');
 assert.equal(publicPdf('https://openreview.net/forum?id=aBC_12'),'https://openreview.net/pdf?id=aBC_12');
 assert.equal(publicPdf('http://127.0.0.1/private'),null);
 const job={files:[{id:'f',name:'manuscript.pdf',version:1}],input:{text:'公开检索：私人草稿'}};
 const source=await resolvePaper(job,{downloadFile:()=>Buffer.from('local')},()=>assert.fail('不外搜所附稿件'));assert.equal(source.label,'manuscript.pdf · v1');
 await assert.rejects(resolvePaper({...job,files:[]},{},async()=>Response.json({message:{items:[{title:['相似标题']} ]}})),/唯一确定/);
 await assert.rejects(resolvePaper({...job,files:[{name:'result.txt'}]},{}),/一篇 PDF/);
 const abstract=await resolvePaper({input:{text:'DOI:10.1234/example'}},{},async()=>Response.json({message:{title:['Example'],DOI:'10.1234/example',abstract:'A verified abstract'}}));
 assert.equal(abstract.abstract.text,'A verified abstract');
});
test('按阅读类型选择章节，拒绝不属于对应页的引句',()=>{
 assert.equal(readingKeys('精读全文').length,11);assert.equal(readingKeys('只要简读').length,2);assert.deepEqual(readingKeys('只解释公式 2'),['info','answer']);
 assert.deepEqual(readingKeys('精读全文',true),['info','brief']);
 const pages=[{page:2,text:'Evidence about the\nresult.'}];checkEvidence([{page:2,quote:'the result'}],pages);
 assert.throws(()=>checkEvidence([{page:1,quote:'result'}],pages));
});
function samplePdf(){
 const text='This fixture compares model A with model B. The matched comparison uses ten samples.';
 const stream='BT /F1 12 Tf 50 700 Td ('+text+') Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 700 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let s='%PDF-1.4\n';const offsets=[0];for(const [i,v] of objects.entries()){offsets.push(s.length);s+=(i+1)+' 0 obj\n'+v+'\nendobj\n';}
 const start=s.length;s+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(s);
}
test('真实任务授权下读取附件、生成中文 PDF、下载校验、租约与成果去重',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'paper-test-')),app=await startServer({port:0,databasePath:join(dir,'test.sqlite'),references:false});
 t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
 let cookie;
 async function api(path,body){const form=body instanceof FormData,r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'x-zhiwu-client':'web',...(cookie?{cookie}:{}),...(!form?{'content-type':'application/json'}:{})},body:form?body:JSON.stringify(body)});
  assert.ok(r.ok,'API '+r.status+' '+path);if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r.headers.get('content-type').includes('application/json')?r.json():Buffer.from(await r.arrayBuffer());}
 await api('/api/auth/register',{name:'测试读者',email:'reader@example.test',password:'Test-paper-2026!'});
 const boot=await api('/api/bootstrap'),wid=boot.workspace.id,cid=boot.conversations[0].id,agent=await api('/api/agents',{workspace_id:wid,manifest:paperReaderManifest,scope:'team'}),client=new AgentClient({platformUrl:app.url,agentToken:agent.token});
 await api('/api/conversations/'+cid+'/members',{members:[agent.agent_id]});
 const form=new FormData();form.append('file',new Blob([samplePdf()],{type:'application/pdf'}),'source.pdf');form.append('metadata',JSON.stringify({workspace_id:wid,scope:'groups',groups:[cid]}));const original=await api('/api/files',form);
 async function send(){await api('/api/conversations/'+cid+'/messages',{client_id:crypto.randomUUID(),text:'@论文阅读小助手 只要简读',file_ids:[original.id],calls:[{agent_id:agent.agent_id,capability_id:'paper.read',input:{text:'只要简读'}}]});return client.poll();}
 const job=await send();assert.equal(job.files[0].id,original.id);assert.equal(await client.pdfArtifact(job),null);
 await assert.rejects(client.pdfArtifact(job,{name:'错误.pdf',bytes:Buffer.from('wrong')}),e=>e.code==='INVALID_PDF');
 const model={async respond({facts}){assert.match(facts.material[0].text,/ten samples/);return {content:JSON.stringify({title:'A test paper',summary:'已整理受控对照。',sections:{info:'这是一份测试材料。',brief:'在相同样本上比较两种模型。记号为 Qᵀ 和 √dₖ。'},figure_page:0,evidence:[{page:1,quote:'ten samples'}]}),model:'gpt-6-fixture'};}};
 await client.execute(job,createPaperReader({client,model}).handlers);
 const done=await api('/api/tasks/'+job.task_id);assert.equal(done.status,'completed',done.error);
 const file=done.output.artifacts[0],saved=await api('/api/files/'+file.id),bytes=await api('/api/files/'+file.id+'/content');
 assert.equal(saved.scope,'groups');assert.deepEqual(saved.groups,[cid]);assert.equal(saved.source_task_id,job.task_id);assert.equal(done.output.sources[0].file_id,original.id);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
 await assert.rejects(client.pdfArtifact(job),e=>e.code==='LEASE_LOST');
 const second=await send(),opts={bytes,name:'阅读报告.pdf'};const one=await client.pdfArtifact(second,opts),two=await client.pdfArtifact(second,opts);
 assert.equal(one.id,two.id);await assert.rejects(client.pdfArtifact(second,{...opts,name:'其他.pdf'}),e=>e.code==='TOOL_ACTION_CONFLICT');
 const other=await api('/api/agents',{workspace_id:wid,scope:'team',manifest:{...paperReaderManifest,agent_key:'research.other',name:'对照助手'}});
 await assert.rejects(new AgentClient({platformUrl:app.url,agentToken:other.token}).pdfArtifact(second),e=>e.code==='LEASE_LOST');
});
