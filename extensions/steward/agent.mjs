import {createStewardCollaboration} from './collaborate.mjs';
export const platformGuide=`智物平台操作说明：
1. 顶部频道菜单用于切换、创建或加入网络；一个频道对应独立网络。
2. 会话页可新建群聊、邀请频道成员与已授权的 Agent；单聊和群聊都保留真实消息。
3. 在群聊输入 @ 选择 Agent 及能力。复杂能力通过表单补充参数，发送后创建任务。群内多 Agent 协作需要分别明确能力和输入。
4. Agent 页面可通过表单或 Manifest 注册、配置能力及输入/输出 Schema，选择仅自己、当前频道或指定群聊共享。独立执行程序需要使用一次性连接凭证启动，在线状态取决于真实心跳。
5. 任务中心可看真实进度、执行记录、待处理事项与结果，并返回来源群聊；待补充或待审批任务需要有权限的人处理。
6. 资源页包含资源台账、文件与成果、自动化规则。设备状态来自关联 Agent 的真实上报；Agent 在线不代表设备在线。
7. 系统管家可回答问题、巡检状态和提供指引；用户明确要求时，可在发起人权限内创建群聊、邀请 Agent 和分派任务，持续追踪子任务并回传到执行群。信息不足时等待补充，外部写入能力需发起人审批；没有修改共享权限或电脑命令工具。
8. 系统管家读取当前群聊与允许共享到此群的信息；不能查询其他私有群聊。`;

const taskNames={queued:'等待领取',running:'进行中',waiting_input:'待补充',waiting_approval:'待审批',waiting_external:'等待外部结果',paused:'暂停',completed:'完成',failed:'失败',canceled:'取消'};
function output(content,{source='local',model=null,facts=null}={}){if(content.length>12000)content=content.slice(0,11940)+'\n\n（内容较多，已显示摘要；可以缩小范围后继续查询。）';return {content,message:content,summary:content.replace(/[*#`]/g,'').slice(0,240),source,model_used:source==='model',model,facts};}
export function createStewardService({context,model,client}){
 const collaboration=client?createStewardCollaboration({client,context,model,guide:platformGuide}):null;
 const handlers={
  'steward.assist':async({text},ctx,job)=>{
   if(collaboration){const executed=await collaboration.execute({text},ctx,job);if(executed)return executed;}
   await ctx.progress({percent:10,message:'正在读取当前群聊有权查看的 Agent、任务与资源状态'});
   const current=await context.collect(job);
   await ctx.progress({percent:30,message:'正在请求系统管家模型'});
   const reply=await model.respond({text,history:current.history,facts:current.facts,guide:platformGuide},ctx.signal);
   await ctx.progress({percent:95,message:'模型已返回回答，准备发送到原群聊'});
   return output(reply.content,{source:'model',model:reply.model});
  },
  'steward.status':async(input,ctx,job)=>{
   await ctx.progress({percent:15,message:'正在巡检当前群聊中的可见状态'});
   const {facts}=await context.collect(job),lines=['**系统管家 · 平台状态巡检**',`范围：${facts.workspace} / ${facts.conversation}`,`- 平台服务：${facts.platform.reachable?'正常':'未确认可达'}${facts.platform.version?' · '+facts.platform.version:''}`,`- 群内人类成员：${facts.humanMembers} 位`,`- 本次读取的群内 Agent：${facts.agents.length} 个，${facts.agents.filter(a=>a.connected).length} 个已连接（最多列出 30 个）`,'','**本群任务**',Object.entries(facts.taskCounts).map(([k,n])=>(taskNames[k]||k)+' '+n).join(' · ')||'当前没有任务'];
   if(facts.agents.length)lines.push('','**Agent 与能力**',...facts.agents.map(a=>`- ${a.name}：${a.connected?'已连接':a.enabled?'等待连接':'已停用'}；${a.capabilities.map(c=>c.name).join('、')||'未公布能力'}`));
   if(facts.resources.length)lines.push('','**最近可见资源（最多 20 项）**',...facts.resources.map(r=>`- ${r.name}：${r.fresh?r.status:'状态待确认'}`));
   lines.push('','以上为直接读取的状态，不依赖模型推理；未修改平台或设备。');
   // Do not duplicate potentially large capability catalogs in the result body.
   return output(lines.join('\n'),{facts:{checkedAt:facts.checkedAt,scope:facts.scope,workspace:facts.workspace,conversation:facts.conversation,humanMembers:facts.humanMembers,platform:facts.platform,taskCounts:facts.taskCounts,listedAgentCount:facts.agents.length,listedResourceCount:facts.resources.length}});
  },
  'steward.guide':async({text},ctx,job)=>{
   await ctx.progress({percent:20,message:'正在整理平台现有功能的使用指引'});
   await context.collect(job);
   return output('**系统管家 · 平台使用指南**\n\n'+platformGuide+'\n\n你可以继续 @系统管家 描述具体目标，让模型给出分工和操作建议。');
  }
 };
 if(collaboration)handlers['steward.collaborate']=(input,ctx,job)=>collaboration.execute(input,ctx,job,{force:true});
 return {handlers};
}
