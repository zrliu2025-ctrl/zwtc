import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptTask,taskAction,taskBucket,taskPercent,filterTasks,taskTimeline} from '../web/task-model.js';
import {createTaskCenterUI} from '../web/task-center-ui.js';
const identity={userId:'alice',role:'member'};
const make=(id,status,extra={})=>({id,status,title:'文本统计',agents:['agent'],chatId:'group-a',requestedBy:'alice',createdTimestamp:10,updatedTimestamp:20,capability:{name:'统计文字'},agentVersion:'1.0.0',events:[],input:{text:'需要处理的内容'},...extra});
test('状态分类区分完成、失败与待处理，取消后的未知外部效果仍需核对',()=>{
 for(const status of ['queued','running'])assert.equal(taskBucket(make('a',status)),'active');
 for(const status of ['paused','waiting_input','waiting_approval','waiting_external'])assert.equal(taskBucket(make('a',status)),'waiting');
 assert.equal(taskBucket(make('a','completed')),'completed');
 for(const status of ['failed','canceled'])assert.equal(taskBucket(make('a',status)),'closed');
 assert.equal(taskBucket(make('a','canceled',{effectStatus:'unknown'})),'waiting');
});
test('待处理操作由处理人和控制权限决定，不为未知外部效果提供重试',()=>{
 const waiting=make('a','waiting_approval',{waiting:{assigned_to:['bob'],message:'请审批采购内容'}});
 assert.equal(taskAction(waiting,identity).mine,false);
 assert.equal(taskAction(waiting,{userId:'bob',role:'member'}).action,'task-input');
 assert.equal(taskAction(waiting,{userId:'bob'}).label,'查看并审批');
 assert.equal(taskAction(waiting,{userId:'charlie',role:'admin'}).action,'task');
 assert.equal(taskAction(make('a','paused'),identity).action,'resume-task');
 assert.equal(taskAction(make('a','paused'),{userId:'bob',role:'member'}).mine,false);
 assert.equal(taskAction(make('a','paused'),{userId:'bob',role:'admin'}).action,'resume-task');
 for(const status of ['paused','waiting_external','canceled']){
  const a=taskAction(make('a',status,{effectStatus:'unknown'}),identity);assert.equal(a.action,'task-open-chat');assert.equal(a.mine,true);
 }
 assert.equal(taskAction(make('a','paused'),{}).mine,false);
});
test('没有回传百分比时不估计进度，JSON null 也是可交付结果',()=>{
 assert.equal(taskPercent(make('a','running')),null);
 assert.equal(taskPercent(make('a','running',{progress:{percent:0}})),0);
 const raw={id:'a',title:'测试结果',status:'completed',output:null,input:{text:'hi'},agent_id:'agent',created_at:10,updated_at:20,events:[{event_key:'done',type:'completed',payload:{output:null},created_at:20}]};
 const task=adaptTask(raw);assert.equal(taskPercent(task),100);assert.equal(task.artifact.content,'null');assert.equal(task.events[0].key,'done');
 assert.equal(adaptTask({...raw,status:'running'}).artifact,null);
 assert.equal(adaptTask({...raw,output:'纯文本结果'}).artifact.content,'纯文本结果');
 assert.equal(taskAction(make('a','completed',{progress:{message:'仍在处理'}}),identity).hint,'执行完成，结果已回传');
 assert.equal(taskAction(make('a','failed',{progress:{message:'仍在处理'},error:'解析失败'}),identity).hint,'解析失败');
});
test('组合筛选支持 Agent、群聊、待我处理和最近更新时间，完成任务不混入失败',()=>{
 const tasks=[make('done','completed',{artifact:{content:'ok'},updatedTimestamp:40}),make('failed','failed',{chatId:'group-b'}),make('mine','waiting_input',{waiting:{assigned_to:['alice']},updatedTimestamp:50}),make('others','waiting_input',{waiting:{assigned_to:['bob']},updatedTimestamp:60})];
 const options={...identity,agentName:()=> 'Office Agent',chatName:id=>id==='group-a'?'智慧办公室':'财务群'};
 assert.deepEqual(filterTasks(tasks,{...options,filter:'completed'}).map(t=>t.id),['done']);
 assert.deepEqual(filterTasks(tasks,{...options,mine:true,query:'OFFICE'}).map(t=>t.id),['mine']);
 assert.equal(filterTasks(tasks,{...options,query:'智慧办公室',chatId:'group-b'}).length,0);
 assert.deepEqual(filterTasks(tasks,options).map(t=>t.id),['others','mine','done','failed']);
});
test('执行记录只展示真实事件，保留服务端顺序和进度零值',()=>{
 const t=make('a','running',{events:[{type:'queued',timestamp:10,payload:{message:'收到补充信息，任务重新入队'}},{type:'running',timestamp:10,payload:{}},{type:'progress',timestamp:10,payload:{percent:0,message:'开始处理'}}]});
 const events=taskTimeline(t);assert.equal(events.length,3);assert.equal(events[0].message,'收到补充信息，任务重新入队');assert.equal(events[2].percent,0);assert.equal(events[1].label,'Agent 开始执行');
});
test('详情与列表完整渲染结果、真实记录、来源会话，并转义 Agent 回传内容',()=>{
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const t=make('a','completed',{artifact:{content:'<script>bad()</script>'},events:[{type:'completed',timestamp:30,payload:{}}]});
 const S={tasks:[t],user:{id:'alice'},users:[{id:'alice',name:'Alice'}],role:'member',agents:[{id:'agent',name:'测试 Agent'}],chats:[{id:'group-a',name:'测试群'}],workspace:{id:'ws'}};
 const ui={taskFilter:'all',taskSearch:'',taskChatFilter:'',taskMine:false,taskSort:'updated',taskLayout:'list',taskId:'a',connection:'connected'};
 const view=createTaskCenterUI({getState:()=>({S,ui}),esc:escape,icon:()=>'',systemArt:()=>'',avatar:()=>'',btn:(label,action)=>`<button data-action="${action}">${label}</button>`,statusBadge:escape,progressBar:()=>''});
 const detail=view.detail(t);assert.ok(detail.includes('执行结果'));assert.ok(detail.includes('任务完成'));assert.ok(detail.includes('&lt;script&gt;'));assert.ok(!detail.includes('<script>'));assert.ok(view.footer(t).includes('task-open-chat'));assert.ok(view.renderCenter().includes('测试群'));
 ui.taskLayout='board';assert.ok(view.renderCenter().includes('tc-board'));ui.taskFilter='waiting';assert.ok(view.renderCenter().includes('没有匹配的任务'));
});
