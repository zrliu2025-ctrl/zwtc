import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
const base=process.env.ZW_PLATFORM_URL||'http://127.0.0.1:4317';if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw new Error('仅允许本地验证');
const fixture=JSON.parse(await readFile('.data/fixtures/demo-users.json','utf8'));
const users=Array.isArray(fixture)?fixture:fixture.users||fixture.accounts;const user=users.find(u=>u.email==='admin@zwtec.test');if(!user)throw new Error('请先运行测试账号脚本');
const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json','x-zhiwu-client':'web'},body:JSON.stringify({email:user.email,password:user.password})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];const headers={cookie,'x-zhiwu-client':'web'};
async function transcript(bytes){const form=new FormData();form.append('file',new Blob([bytes],{type:'audio/wav'}),'sample.wav');const started=Date.now(),r=await fetch(base+'/api/voice/transcriptions',{method:'POST',headers,body:form});return {status:r.status,elapsedMs:Date.now()-started,...await r.json()};}
function silent(seconds){const bytes=Buffer.alloc(44+seconds*16000*2);bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);return bytes;}
const checks=[];const status=await(await fetch(base+'/api/voice/status',{headers})).json();assert.equal(status.ready,true);checks.push('本地识别服务已就绪');
const sample=await transcript(await readFile('.data/voice-qa/office-sample.wav'));assert.equal(sample.status,200,JSON.stringify(sample));assert.match(sample.text,/(安排|安排行|会议|會議)/);assert.match(sample.text,/(三点|三點|3点|3點)/);checks.push('合成中文样例经真实模型转写成功');
const quiet=await transcript(silent(2));assert.equal(quiet.status,422);assert.equal(quiet.error.code,'NO_SPEECH');checks.push('真实无声音频可恢复');
const long=await transcript(silent(61));assert.equal(long.status,422);assert.equal(long.error.code,'AUDIO_DURATION');checks.push('真实解码限制 60 秒');
const invalid=await transcript(new TextEncoder().encode('this is not an audio file'));assert.equal(invalid.status,400);checks.push('无效音频被拒绝');
const replay=await transcript(await readFile('.data/voice-qa/office-sample.wav'));assert.equal(replay.status,200);checks.push('错误后可直接再次识别');
const result={at:new Date().toISOString(),mode:sample.mode,sample:{expected:'请帮我安排明天下午三点的团队会议，并通知研发部的同事。',actual:sample.text,duration:sample.duration,elapsedMs:sample.elapsedMs,retryElapsedMs:replay.elapsedMs},checks};await writeFile('.data/fixtures/voice-result.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));await fetch(base+'/api/auth/logout',{method:'POST',headers});
