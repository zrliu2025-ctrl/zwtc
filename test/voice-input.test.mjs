import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceUI} from '../web/voice-input.js';
const tick=()=>new Promise(r=>setImmediate(r));
function setup({getUserMedia=async stream=>stream,transcribe=async()=>({text:'识别后的草稿'})}={}){
 let stopped=0,records=[],calls=[],rendered=0;
 const stream={getTracks:()=>[{stop:()=>stopped++}]};
 class Recorder{static isTypeSupported(){return true;}constructor(){this.state='inactive';this.mimeType='audio/webm';records.push(this);}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'],{type:'audio/webm'})});this.onstop?.();}}
 const S={user:{id:'user-a'},chats:[{id:'chat-a'},{id:'chat-b'}]},ui={chatId:'chat-a',drafts:{'chat-a':'原来的内容','chat-b':'其他会话'},modal:null};
 const api=async(path,options)=>{calls.push(path);return path.endsWith('/status')?{ready:true,mode:'local'}:transcribe(options);};
 const browser={window:{isSecureContext:true,addEventListener(){}},document:{hidden:false,addEventListener(){},getElementById(){return null;}},navigator:{mediaDevices:{getUserMedia:()=>getUserMedia(stream)}},MediaRecorder:Recorder};
 const app=createVoiceUI({getState:()=>({S,ui}),api,esc:s=>String(s),icon:()=>'',btn:()=>'',shell:(title,body)=>title+body,render:()=>rendered++,toast(){},persistDrafts(){},browser});
 return {app,S,ui,calls,records,stream,browser,get stopped(){return stopped;}};
}
test('麦克风授权拒绝后可原地重试；取消迟到的授权会立即释放音轨',async()=>{
 let resolve,attempts=0;const x=setup({getUserMedia:stream=>{attempts++;if(attempts===1)return Promise.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'}));return new Promise(r=>resolve=()=>r(stream));}});await x.app.action('voice-input');await x.app.action('voice-start');assert.match(x.app.modal(x.ui.modal),/未获得麦克风权限/);const pending=x.app.action('voice-start');x.app.cancel();resolve();await pending;assert.equal(x.stopped,1);assert.equal(x.records.length,0);assert.equal(x.ui.drafts['chat-a'],'原来的内容');
});
test('录音停止后转写追加到原会话草稿，释放麦克风，不触发消息发送',async()=>{
 const x=setup({getUserMedia:async stream=>stream});await x.app.action('voice-input');await x.app.action('voice-start');assert.equal(x.records[0].state,'recording');await x.app.action('voice-stop');await tick();assert.equal(x.stopped,1);assert.equal(x.ui.drafts['chat-a'],'原来的内容\n识别后的草稿');assert.equal(x.ui.drafts['chat-b'],'其他会话');assert.equal(x.ui.modal,null);assert.deepEqual(x.calls,['/api/voice/status','/api/voice/transcriptions']);x.app.cancel();
});
test('识别期间取消或切换会话，即使服务晚返回也不会写入任何草稿',async()=>{
 let finish;const x=setup({getUserMedia:async stream=>stream,transcribe:()=>new Promise(r=>finish=r)});await x.app.action('voice-input');await x.app.action('voice-start');await x.app.action('voice-stop');assert.ok(finish);x.app.cancel();x.ui.chatId='chat-b';finish({text:'迟到的结果'});await tick();assert.deepEqual(x.ui.drafts,{'chat-a':'原来的内容','chat-b':'其他会话'});
});
test('文件读取期间关闭语音窗口，迟到的文件不会开始识别',async()=>{
 let read;const x=setup();await x.app.action('voice-input');const pending=x.app.fileInput({id:'voice-audio-file',files:[{name:'sample.wav',type:'audio/wav',size:50,arrayBuffer:()=>new Promise(r=>read=r)}]});x.app.cancel();x.ui.modal=null;read(new Uint8Array(50).buffer);await pending;assert.deepEqual(x.calls,['/api/voice/status']);assert.equal(x.ui.drafts['chat-a'],'原来的内容');
});
