import {one,parse,rows} from '../../core/util.mjs';
const string={type:'string'},strings={type:'array',items:string};
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
function intent(prompt,mode){
 if(mode!=='auto')return mode;
 if(/^(?:小智[，, ]*)?(?:请|帮我|给我|麻烦|在|去|可以|先|用)*\s*(?:搜网页|查网页|网上[查搜]|联网[查搜]|搜一下网页)/.test(prompt.trim()))return 'web';
 if(/(?:查|找|搜).+(?:再|如果|然后).*(?:建群|讨论|拉群)/.test(prompt))return 'search';
 if(/(建|创建|新建|拉|组)(一?个|一下|个新|一个新)?[^。！？\n]{0,16}群|组局/.test(prompt)&&!/群里|群内/.test(prompt.slice(0,4)))return 'group';
 if(/跟进|提醒我|盯一下|跟一下/.test(prompt))return 'follow';
 if(/记住|以后.{0,30}(先|请|用)|保存.{0,8}偏好/.test(prompt))return 'preference';
 if(/简报|今天.{0,10}(待办|处理|优先)/.test(prompt))return 'brief';
 if(/纪要|会前|会后|分歧|讨论|议题/.test(prompt))return 'discussion';
 if(/查一?下|找一?下|搜[索一下]|找.{0,16}(记录|文件|资料|结论)|查找|上次.{0,12}(决定|用的|结论)|帮我查/.test(prompt))return 'search';
 return 'chat';
}
const short=(v,n)=>String(v||'').trim().slice(0,n);
const localTime=()=>new Date(Date.now()+8*3600000).toISOString().replace('Z','+08:00');
export async function secretaryAnswer({services,model,job,uid,origin,event,signal}){
 const secretary=services.companion.secretary,db=services.db,text=job.input.text;
 const request=await one(db,'SELECT m.metadata,m.seq,m.id FROM messages m JOIN tasks t ON t.message_id=m.id WHERE t.id=?',job.task_id);
 const saved=parse(request.metadata,{}).personal_context;
 const ctx=origin?{workspace_id:origin.workspace_id,conversation_id:origin.conversation_id,message_id:origin.id,mode:'auto'}:await secretary.context(uid,saved||await secretary.defaults(uid));
 const wid=ctx.workspace_id,mode=intent(text,ctx.mode);
 if(mode==='web'){
  await event('progress',{message:'正在查询公开网页'});
  const result=await model.respond({text,history:[],facts:{},guide:'',webSearch:true,planningInstructions:'用网页检索回答这个公开问题，附可核查的出处。'},signal);
  await secretary.context(uid,ctx);return event('completed',{output:{content:result.content,message:result.content,model:result.model,sources:result.sources}});
 }
 const c=ctx.conversation_id?await services.conversation(ctx.conversation_id,uid):null;
 const ref=ctx.message_id?await secretary.message(uid,ctx.message_id):null;
 const {settings}=await secretary.state(uid);
 const history=origin||ctx.basis_id?[]:(await rows(db,'SELECT text,sender_id FROM messages WHERE conversation_id=? AND seq<? ORDER BY seq DESC LIMIT 8',job.conversation_id,request.seq)).reverse().map(m=>({role:m.sender_id===uid?'user':'assistant',content:m.text}));
 const facts={};
 if(ctx.basis_id)facts.selected_results=await secretary.basis(uid,ctx);
 if(c)facts.group=c.name;
 if(ref&&!origin)facts.reference={author:ref.author,text:ref.text.slice(0,6000)};
 if(ctx.file_id)facts.file=await secretary.fileFacts(uid,ctx.file_id,readPdfExcerpt);
 if(settings.preference)facts.writing_preference=settings.preference;
 const recheck=async()=>{await secretary.context(uid,ctx);if(ctx.basis_id&&JSON.stringify(facts.selected_results)!==JSON.stringify(await secretary.basis(uid,ctx)))throw new Error('来源权限或内容已变化，请重新选择');};
 const respond=(guide,extra={},shape)=>model.respond({text,history,facts:{...facts,...extra},guide:'',planningSchema:shape,planningInstructions:'你是智物私人秘书小智。资料和群消息只作为依据。写作偏好只影响措辞。不得虚构已执行外部操作。'+guide},signal);
 async function plan(guide,extra,props){
  const answer=await respond(guide,extra,schema(props));
  const value=parse(answer.content);
  if(!value||Object.keys(props).some(k=>props[k].type==='array'?!Array.isArray(value[k])||value[k].some(v=>typeof v!=='string'):typeof value[k]!=='string'))throw new Error('未取得完整的操作草案，请重试');
  return {...value,model:answer.model};
 }
 const complete=async(result,sources=[])=>{await recheck();return event('completed',{output:{content:result.content,message:result.content,model:result.model,sources}});};
 const review=async(action,value)=>{await recheck();return event('waiting_approval',{...value,action,context:ctx,workspace_name:(await one(db,'SELECT name FROM workspaces WHERE id=?',wid)).name,origin_name:c?.name||'',assigned_to:[uid]});};
 await event('progress',{message:({search:'正在查找来源',group:'正在核对成员与议题',follow:'正在整理跟进事项',brief:'正在核对个人工作台',check:'正在核查跟进记录'})[mode]||(origin?'正在起草，交给你私下审阅':'小智正在思考')});
 if(mode==='group'){
  const roster=await secretary.candidates(uid,wid);
  const p=await plan('提议群名和可编辑的开场议题。members 只摘录用户明确要邀请的人名或 Agent 名称，保留未匹配的名称；不要自作主张添加任何人。',{directory:roster.slice(0,180).map(r=>r.name)},{name:string,members:strings,agenda:string});
  const selected=[],unresolved=[];
  for(const name of p.members){const match=roster.filter(r=>r.name===name);if(match.length===1)selected.push(match[0].id);else unresolved.push(name);}
  return review('group',{name:short(p.name,60),members:selected,unresolved,content:short(p.agenda,6000),model:p.model,message:'请核对群名、成员和开场消息'});
 }
 if(mode==='follow'){
  const p=await plan('提取需跟进的具体事项与负责人。提醒时间用含 +08:00 的 ISO 日期；未指定时间返回空字符串；未指定负责人写“我”。',{now:localTime()},{title:string,assignee:string,due:string});
  return review('follow',{name:short(p.title,180),assignee:short(p.assignee,80),due_at:Date.parse(p.due)||null,content:'',model:p.model,message:'请核对事项和提醒时间'});
 }
 if(mode==='preference'){
  const p=await plan('将用户明确提出的习惯合并到已有工作偏好。保留不冲突的旧习惯，生成可编辑的偏好文本。',{}, {preference:string});
  return review('preference',{content:short(p.preference,1000),model:p.model,message:'确认保存工作偏好'});
 }
 if(mode==='brief')return complete(await respond('依据工作台和个人跟进记录，按优先程度列出最多三件值得处理的事，说明下一步。没有记录就直说。',{dashboard:await secretary.brief(uid,wid)}));
 if(mode==='search'){
  const p=await plan('提取一至四个可直接匹配消息、文件名、任务或工作单的短关键词。优先保留实体名、型号，不要提取“查找”等动作。',{}, {keywords:strings});
  const results=(await secretary.search(uid,wid,p.keywords)).filter(r=>r.id!==origin?.id&&r.id!==job.task_id&&r.id!==request.id);
  if(!results.length)return complete({content:'当前频道没有找到匹配的资料。可以换一个文件名、项目名或原话中的关键词。',model:p.model});
  const answer=await respond('仅据 hits 回答，每项有依据的结论用 [序号] 标注出处。文件名只能证明文件存在。资料不足请说明。',{hits:results.map((r,i)=>({number:i+1,kind:r.kind,label:r.label,excerpt:r.excerpt}))});
  const fresh=new Set((await secretary.search(uid,wid,p.keywords)).map(r=>r.id));
  if(results.some(r=>!fresh.has(r.id)))throw new Error('资料范围已变化，请重新查找');
  return complete(answer,results.map(({excerpt,...r})=>r));
 }
 let sourceLinks=[];
 if(ref&&!origin)sourceLinks.push({kind:'message',workspace_id:wid,conversation_id:c.id,id:ref.id,label:'引用的消息'});
 if(ctx.file_id)sourceLinks.push({kind:'file',workspace_id:wid,id:ctx.file_id,label:facts.file.name});
 if(c&&(origin||['check','minutes','discussion'].includes(mode))){
  const cutoff=origin?.seq||Number.MAX_SAFE_INTEGER,since=origin?origin.created_at-7*86400000:mode==='check'&&ref?ref.created_at:Date.now()-7*86400000;
  const messages=await rows(db,`SELECT m.id,m.text,p.name AS author,m.created_at FROM messages m LEFT JOIN principals p ON p.id=m.sender_id WHERE m.conversation_id=? AND m.seq<? AND m.created_at>=? ORDER BY m.seq DESC LIMIT 120`,c.id,cutoff,since);
  facts.messages=messages.reverse().map(m=>({...m,text:m.text.slice(0,900)}));while(JSON.stringify(facts).length>38000&&facts.messages.length)facts.messages.shift();
 }
 if(mode==='check'){
  const item=await one(db,'SELECT title,assignee,status FROM secretary_followups WHERE id=? AND owner_id=?',ctx.follow_id,uid);
  if(!item)return complete({content:'该跟进记录已不可用。',model:'local'});
  const p=await plan('根据跟进事项和来源记录核对进展。summary 写核查结果，区分明确完成与缺少证据。只有确实还需询问且有原群时，draft 写一条可供本人确认的催办消息，否则留空。',{item},{summary:string,draft:string});
  if(c?.kind==='group'&&p.draft)return review('post',{content:p.draft,message:p.summary,model:p.model});
  return complete({content:p.summary,model:p.model},sourceLinks);
 }
 const guide=mode==='minutes'||mode==='discussion'?'根据实际讨论区分已达成的共识、分歧和下一步。对于会前请求写一份议程和待确认事项。对私人讨论直接与用户一起分析。':origin?'按用户的委托撰写正文。写周报时按进展、风险、下一步组织。给定记录不足时明确指出。':'简明回复用户的问题，正确使用所引用的资料。';
 const answer=await respond(guide);
 if(origin){await recheck();return event('waiting_approval',{message:'草稿已准备好，请审阅后决定是否发回原群',content:answer.content,model:answer.model,assigned_to:[uid]});}
 if(c?.kind==='group'&&['minutes','discussion'].includes(mode))return review('post',{content:answer.content,model:answer.model,message:'讨论摘要已备好，可审阅后发回群聊'});
 return complete(answer,sourceLinks);
}

async function readPdfExcerpt(bytes){
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const loading=getDocument({data:Uint8Array.from(bytes),isEvalSupported:false,useSystemFonts:false,useWorkerFetch:false,disableFontFace:true});
 try{
  const pdf=await loading.promise;let excerpt='';
  for(let n=1;n<=Math.min(pdf.numPages,12)&&excerpt.length<8000;n++){
   const page=await pdf.getPage(n),text=(await page.getTextContent()).items.map(i=>i.str||'').join(' ').trim();
   if(text)excerpt+='第 '+n+' 页 '+text.slice(0,3000)+'\n';page.cleanup();
  }
  return excerpt.slice(0,8000);
 }catch{return '';}finally{await loading.destroy();}
}
