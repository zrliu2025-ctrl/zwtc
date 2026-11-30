const labels={queued:'等待领取',running:'进行中',waiting_input:'待补充',waiting_approval:'待审批',waiting_external:'等待结果',paused:'已暂停',completed:'已完成',failed:'失败',canceled:'已取消',unavailable:'无权读取'};
export const platformActionLabels={'conversation.create':'创建群聊','conversation.invite_agents':'邀请 Agent','task.dispatch':'分派任务'};
export function renderCollaborationLinks(output,{esc,icon,id=''}){
 const value=output?.collaboration;if(!value)return '';
 const groups=Array.isArray(value.conversations)?value.conversations.slice(0,8):[],children=Array.isArray(value.children)?value.children.slice(0,16):[];
 if(!groups.length&&!children.length)return '';
 const group=c=>`<button class="collaboration-link" data-action="chat" data-id="${esc(c.id)}" aria-label="打开协作群 ${esc(c.name||'群聊')}">${icon('chat')}<span>${esc(c.name||'协作群聊')}</span><small>进入群聊</small>${icon('right')}</button>`;
 const child=c=>{const tone=c.status==='completed'?'done':['failed','unavailable'].includes(c.status)?'error':['queued','running'].includes(c.status)?'active':'waiting';return `<button class="collaboration-link" data-action="task" data-id="${esc(c.id)}" aria-label="查看执行任务 ${esc(c.title||'协作任务')}">${icon('tasks')}<span>${esc(c.title||'协作任务')}</span><small class="collaboration-state ${tone}">${esc(labels[c.status]||'状态待确认')}</small>${icon('right')}</button>`;};
 return `<div class="collaboration-links" aria-label="协作群聊和执行任务">${groups.map(group).join('')}${children.slice(0,4).map(child).join('')}${children.length>4?`<details id="collaboration-more-${esc(id)}"><summary>还有 ${children.length-4} 个执行任务</summary>${children.slice(4).map(child).join('')}</details>`:''}</div>`;
}
