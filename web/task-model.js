// Task presentation is derived from the protocol, independent of Agent business logic.
export const taskLabels={queued:'等待领取',running:'进行中',waiting_input:'待补充',waiting_approval:'待审批',waiting_external:'等待外部结果',paused:'已暂停',completed:'已完成',failed:'执行失败',canceled:'已取消',rejected:'已拒绝'};
export function taskBucket(t){return t.effectStatus==='unknown'||t.waiting?.effect_unknown?'waiting':['queued','running'].includes(t.status)?'active':t.status==='paused'||t.status.startsWith('waiting_')?'waiting':t.status==='completed'?'completed':'closed';}
export function taskPercent(t){return t.status==='completed'?100:Number.isFinite(t.progress?.percent)?Math.max(0,Math.min(100,t.progress.percent)):null;}
export function adaptTask(t){
 const output=t.output,plain=typeof output==='string'?output:typeof output?.content==='string'?output.content:null;
 return {id:t.id,revision:t.revision,title:t.title,chatId:t.conversation_id,messageId:t.message_id,status:t.status==='canceled'&&t.progress?.decision==='rejected'?'rejected':t.status,createdAt:new Date(t.created_at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}),createdTimestamp:t.created_at,updatedTimestamp:t.updated_at,input:t.input,request:typeof t.input?.text==='string'?t.input.text:JSON.stringify(t.input),agents:[t.agent_id],eventsTotal:t.events_total||t.events?.length||0,events:(t.events||[]).map(e=>({seq:e.seq,key:e.event_key,type:e.type,payload:e.payload||{},timestamp:e.created_at})),waiting:t.waiting,error:t.error,effectStatus:t.effect_status,capability:t.capability,progress:t.progress,attempt:t.attempt,agentVersion:t.agent_version,requestedBy:t.requested_by,output,artifact:t.status==='completed'?{name:t.title.replace(/[\\/]/g,'-')+(plain!==null?'.txt':'.json'),content:plain!==null?plain:JSON.stringify(output??null,null,2)}:null};
}
export function taskAction(t,{userId,role}={}){
 const controls=!!userId&&(t.requestedBy===userId||['owner','admin'].includes(role)),unknown=t.effectStatus==='unknown'||t.waiting?.effect_unknown;
 if(unknown&&t.status==='waiting_external'&&t.capability?.id==='printer.print'&&t.requestedBy===userId)return {label:'已看到出纸，确认完成',action:'confirm-print',mine:true,hint:'现场看到本次打印成品后，可确认任务完成。'};
 if(unknown)return {label:'核对执行结果',action:'task-open-chat',mine:controls||!!t.waiting?.assigned_to?.includes(userId),hint:'外部操作结果未确认，请回到来源对话核对。'};
 if(t.status==='paused')return {label:controls?'继续任务':'查看详情',action:controls?'resume-task':'task',mine:controls,hint:'任务已暂停，等待发起者或管理员继续。'};
 if(t.status.startsWith('waiting_')){
  const assigned=!!t.waiting?.assigned_to?.includes(userId),labels={waiting_input:'补充信息',waiting_approval:'查看并审批',waiting_external:'补充结果'};
  return {label:assigned?labels[t.status]:'查看详情',action:assigned?'task-input':'task',mine:assigned,hint:t.waiting?.message||t.waiting?.reason||taskLabels[t.status]};
 }
 return {label:t.artifact?'查看结果':'查看详情',action:t.artifact?'artifact':'task',mine:false,hint:t.status==='rejected'?t.progress?.message||'已拒绝执行':t.status==='completed'?'执行完成，结果已回传':t.error||(['queued','canceled','failed'].includes(t.status)?(t.status==='queued'?'等待 Agent 连接并领取任务':taskLabels[t.status]):t.progress?.message||taskLabels[t.status])};
}
export function filterTasks(tasks,{filter='all',query='',chatId='',mine=false,sort='updated',userId,role,agentName=()=>'',chatName=()=>''}={}){
 const q=query.trim().toLocaleLowerCase();
 return tasks.filter(t=>(filter==='all'||taskBucket(t)===filter)&&(!chatId||t.chatId===chatId)&&(!mine||taskAction(t,{userId,role}).mine)&&(!q||[t.title,t.request,agentName(t.agents[0]),chatName(t.chatId)].join(' ').toLocaleLowerCase().includes(q))).sort((a,b)=>(sort==='created'?b.createdTimestamp-a.createdTimestamp:b.updatedTimestamp-a.updatedTimestamp)||b.createdTimestamp-a.createdTimestamp||a.id.localeCompare(b.id));
}
const eventLabels={queued:'任务入队',running:'Agent 开始执行',progress:'进度更新',checkpoint:'执行检查点',message:'Agent 消息',waiting_input:'等待补充信息',waiting_approval:'等待审批',waiting_external:'等待外部结果',effect_unknown:'执行结果待核对',completed:'任务完成',failed:'执行失败',paused:'任务已暂停',canceled:'任务已取消'};
export function taskTimeline(t){return t.events.map(e=>({...e,label:eventLabels[e.type]||'执行记录',message:e.payload.message||'',percent:Number.isFinite(e.payload.percent)?e.payload.percent:null}));}
