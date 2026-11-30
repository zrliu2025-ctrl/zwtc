const zone='Asia/Shanghai';
const day=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const date=new Intl.DateTimeFormat('zh-CN',{timeZone:zone,month:'long',day:'numeric',weekday:'short'});
const time=new Intl.DateTimeFormat('zh-CN',{timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:false});
export function timelineEntries(messages,{gapMinutes=15,groupMinutes=3}={}){
 return messages.map((message,index)=>{
  const previous=messages[index-1],stamp=Number(message.createdAt),prior=Number(previous?.createdAt),valid=Number.isFinite(stamp)&&stamp>0,priorValid=Number.isFinite(prior)&&prior>0,sameDay=valid&&priorValid&&day.format(stamp)===day.format(prior),gap=stamp-prior;
  const divider=valid&&(!previous||!priorValid||!sameDay)?{kind:'day',label:date.format(stamp)}:valid&&gap>=gapMinutes*60000?{kind:'gap',label:time.format(stamp)}:null;
  const grouped=!!previous&&!divider&&sameDay&&gap>=0&&gap<=groupMinutes*60000&&message.sender===previous.sender&&message.sender!=='system';
  return {message,divider,grouped};
 });
}
export function quoteExcerpt(text,limit=120){const plain=String(text??'').replace(/```[^\n]*\n?/g,'').replace(/^[\t ]*(?:>+\s?|[-*]\s+|\d+[.)、]\s+)/gm,'').replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/`([^`\n]+)`/g,'$1');const chars=Array.from(plain.replace(/\s+/g,' ').trim());return chars.length>limit?chars.slice(0,limit).join('')+'…':chars.join('');}
export function formatMessageText(value,{escape,renderPlain=escape}){
 function inline(text){let html='',cursor=0;const token=/`([^`\n]+)`|\*\*([^*\n]+)\*\*|https?:\/\/[^\s<>]+/g;for(const match of text.matchAll(token)){
  html+=renderPlain(text.slice(cursor,match.index));
  if(match[1]!==undefined)html+='<code>'+escape(match[1])+'</code>';
  else if(match[2]!==undefined)html+='<strong>'+renderPlain(match[2])+'</strong>';
  else{const raw=match[0],url=raw.replace(/[.,;!?，。；！？、）)\]]+$/g,'');let parsed;try{parsed=new URL(url);}catch{}html+=parsed&&['http:','https:'].includes(parsed.protocol)?`<a href="${escape(parsed.href)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>`:escape(url);html+=escape(raw.slice(url.length));}
  cursor=match.index+match[0].length;
 }return html+renderPlain(text.slice(cursor));}
 const lines=String(value??'').split('\n'),parts=[];let index=0;
 while(index<lines.length){const line=lines[index];if(!line.trim()){index++;continue;}
  if(/^\s*```/.test(line)){const code=[];index++;while(index<lines.length&&!/^\s*```/.test(lines[index]))code.push(lines[index++]);if(index<lines.length)index++;parts.push('<pre><code>'+escape(code.join('\n'))+'</code></pre>');continue;}
  if(/^\s*>\s?/.test(line)){const quote=[];while(index<lines.length&&/^\s*>\s?/.test(lines[index]))quote.push(inline(lines[index++].replace(/^\s*>\s?/,'')));parts.push('<blockquote>'+quote.join('<br>')+'</blockquote>');continue;}
  const heading=line.match(/^\s*(#{1,6})\s+(.+)$/);
  if(heading){const level=Math.min(6,heading[1].length+2);parts.push('<h'+level+'>'+inline(heading[2])+'</h'+level+'>');index++;continue;}
  const list=line.match(/^\s*(?:([-*])|\d+[.)、])\s+(.+)$/);if(list){const ordered=!list[1],start=ordered?Number(line.match(/^\s*(\d+)/)?.[1]):1,items=[];while(index<lines.length){const item=lines[index].match(/^\s*(?:([-*])|\d+[.)、])\s+(.+)$/);if(!item||!item[1]!==ordered)break;items.push('<li>'+inline(item[2])+'</li>');index++;}const tag=ordered?'ol':'ul';parts.push('<'+tag+(ordered&&Number.isSafeInteger(start)&&start!==1?' start="'+start+'"':'')+'>'+items.join('')+'</'+tag+'>');continue;}
  const paragraph=[];while(index<lines.length&&lines[index].trim()&&!/^\s*(?:#{1,6}\s|```|>\s?|[-*]\s|\d+[.)、]\s)/.test(lines[index]))paragraph.push(inline(lines[index++]));if(!paragraph.length)paragraph.push(inline(lines[index++]));parts.push('<p>'+paragraph.join('<br>')+'</p>');
 }return parts.join('');
}
