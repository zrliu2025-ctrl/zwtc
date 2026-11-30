import {fail,json} from '../core/util.mjs';
const MAX_BYTES=8*1024*1024;
const audioTypes=new Set(['audio/webm','audio/ogg','audio/wav','audio/x-wav','audio/mp4','audio/mpeg','audio/aac','audio/flac','video/webm']);
// The platform speaks an OpenAI-compatible transcription API. Engines remain replaceable.
export function createVoiceService({baseUrl=process.env.ASR_BASE_URL||'',apiKey=process.env.ASR_API_KEY||'',model=process.env.ASR_MODEL||'small',timeoutMs=90000,fetcher=fetch}={}){
 let active=0;const users=new Set(),attempts=new Map();
 const configured=!!baseUrl;let endpoint;if(configured){const url=new URL(baseUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Invalid ASR_BASE_URL');endpoint=baseUrl.replace(/\/$/,'');}
 const local=configured&&['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint).hostname);
 async function status(){if(!configured)return json({enabled:false,ready:false,reason:'语音识别服务尚未配置',maxSeconds:60,maxBytes:MAX_BYTES});let ready=false;try{if(local){const r=await fetcher(endpoint.replace(/\/v1$/,'')+'/health',{headers:apiKey?{authorization:'Bearer '+apiKey}:{},signal:AbortSignal.timeout(2500)});ready=r.ok;}else ready=true;}catch{}return json({enabled:true,ready,mode:local?'local':'remote',label:local?'本地语音识别':'语音识别服务',reason:ready?'':'识别服务暂时离线，请稍后重试',maxSeconds:60,maxBytes:MAX_BYTES});}
 async function transcribe(request,user){
  if(!configured)fail(503,'VOICE_UNAVAILABLE','语音识别服务尚未配置，请先使用文字输入。');
  if(users.has(user.id)||active>=2)fail(429,'VOICE_BUSY','识别正在进行，请稍后再试。');
  const recent=(attempts.get(user.id)||[]).filter(t=>t>Date.now()-60000);if(recent.length>=8)fail(429,'VOICE_RATE_LIMIT','语音请求过于频繁，请稍后再试。');
  if(attempts.size>1000)for(const [uid,times]of attempts)if(times.at(-1)<Date.now()-60000)attempts.delete(uid);
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data'))fail(400,'AUDIO_REQUIRED','请录制语音或选择音频文件。');
  if(Number(request.headers.get('content-length')||0)>MAX_BYTES+65536)fail(413,'AUDIO_TOO_LARGE','音频最大为 8 MB。');
  let form;try{form=await request.formData();}catch{fail(400,'AUDIO_INVALID','无法读取音频，请重新录制。');}
  const file=form.get('file');if(!file||typeof file.arrayBuffer!=='function'||!file.size)fail(400,'AUDIO_REQUIRED','音频为空，请重新录制。');
  if(file.size>MAX_BYTES)fail(413,'AUDIO_TOO_LARGE','音频最大为 8 MB。');
  if(!audioTypes.has(file.type.split(';')[0]))fail(415,'AUDIO_TYPE','请选择 WAV、MP3、M4A、WebM 或 Ogg 音频。');
  attempts.set(user.id,[...recent,Date.now()]);users.add(user.id);active++;
  const control=new AbortController(),abort=()=>control.abort();request.signal.addEventListener('abort',abort,{once:true});let timedOut=false;const timer=setTimeout(()=>{timedOut=true;control.abort();},timeoutMs);const started=Date.now();
  try{
   if(request.signal.aborted)control.abort();const payload=new FormData();payload.append('file',file,'speech');payload.append('model',model);payload.append('language','zh');payload.append('response_format','json');
   let response;try{response=await fetcher(endpoint+'/audio/transcriptions',{method:'POST',headers:apiKey?{authorization:'Bearer '+apiKey}:{},body:payload,signal:control.signal});}catch{if(timedOut)fail(504,'VOICE_TIMEOUT','识别超时，请重试或缩短录音。');if(request.signal.aborted)fail(499,'VOICE_CANCELED','已取消识别。');fail(503,'VOICE_OFFLINE','暂时无法连接语音识别服务，请稍后重试。');}
   let doc;try{const raw=await response.text();if(raw.length>32000)throw new Error('size');doc=JSON.parse(raw);}catch{fail(502,'VOICE_BAD_RESPONSE','识别服务返回异常，请稍后重试。');}
   if(!response.ok){const code=doc.error?.code||doc.detail?.code;if(code==='NO_SPEECH')fail(422,'NO_SPEECH','没有听到清晰语音，请靠近麦克风再试一次。');if(code==='AUDIO_DURATION')fail(422,'AUDIO_DURATION','单次语音最长 60 秒，请缩短后重试。');if(response.status===400||response.status===415)fail(400,'AUDIO_INVALID','音频无法解码，请重新录制。');if(response.status===429)fail(429,'VOICE_BUSY','识别服务忙，请稍后重试。');fail(503,'VOICE_SERVICE_ERROR','语音识别暂时不可用，请稍后重试。');}
   if(typeof doc.text!=='string'||doc.text.length>8000)fail(502,'VOICE_BAD_RESPONSE','识别结果格式不正确，请重试。');if(!doc.text.trim())fail(422,'NO_SPEECH','没有听到清晰语音，请重新录制。');
   return json({text:doc.text.trim(),duration:typeof doc.duration==='number'?doc.duration:null,elapsedMs:Date.now()-started,mode:local?'local':'remote'});
  }finally{clearTimeout(timer);request.signal.removeEventListener('abort',abort);users.delete(user.id);active--;}
 }
 return {status,transcribe};
}
