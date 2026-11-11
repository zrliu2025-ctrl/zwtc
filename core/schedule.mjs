import {fail} from './util.mjs';
const formatters=new Map();
function parts(time,zone){let f=formatters.get(zone);if(!f){try{f=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});f.format(time);}catch{fail(400,'INVALID_TIMEZONE','时区不正确');}formatters.set(zone,f);}return Object.fromEntries(f.formatToParts(time).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));}
const localStamp=p=>Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0);
export function nextDaily(after,time,zone='Asia/Shanghai'){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail(400,'INVALID_SCHEDULE','每日时间使用 HH:mm 格式');
 const p=parts(after,zone),[hour,minute]=time.split(':').map(Number),base=Date.UTC(p.year,p.month-1,p.day);
 // Collect both sides of a potential DST transition. A repeated local time runs once;
 // a local time missing due to DST is skipped instead of silently shifting the rule.
 const offsets=new Set([-86400000,0,86400000,172800000].map(delta=>{const t=after+delta;return localStamp(parts(t,zone))-Math.floor(t/60000)*60000;}));
 for(let day=0;day<4;day++){
  const date=new Date(base+day*86400000),wanted={year:date.getUTCFullYear(),month:date.getUTCMonth()+1,day:date.getUTCDate(),hour,minute},target=localStamp(wanted);
  const candidates=[...offsets].map(offset=>target-offset).filter(t=>localStamp(parts(t,zone))===target).sort((a,b)=>a-b);
  if(candidates.length&&candidates[0]>after)return candidates[0];
 }
 fail(400,'INVALID_SCHEDULE','无法计算下一次运行时间');
}
export function normalizeTrigger(kind,config={}){
 if(!config||typeof config!=='object'||Array.isArray(config))fail(400,'INVALID_TRIGGER_CONFIG','触发配置需要为 JSON 对象');
 if(kind==='interval'){const minutes=Number(config.minutes);if(!Number.isInteger(minutes)||minutes<1||minutes>10080)fail(400,'INVALID_INTERVAL','间隔需为 1 至 10080 分钟的整数');return {minutes};}
 if(kind==='daily'){const zone=String(config.timezone||'Asia/Shanghai'),time=String(config.time||'09:00');nextDaily(Date.now(),time,zone);return {time,timezone:zone};}
 if(kind==='event'){const types=['message.created','task.completed','task.failed','file.created','file.version','work_item.updated','resource.state'];if(!types.includes(config.type))fail(400,'INVALID_EVENT_TRIGGER','请选择支持的事件类型');const entity_id=config.entity_id?String(config.entity_id):'',status=config.status?String(config.status):'';if(entity_id.length>100||status.length>40)fail(400,'INVALID_EVENT_FILTER','事件筛选条件过长');return {type:config.type,entity_id,status};}
 fail(400,'INVALID_TRIGGER','请选择定时或事件触发方式');
}
export const nextRun=(kind,config,after)=>kind==='interval'?after+config.minutes*60000:kind==='daily'?nextDaily(after,config.time,config.timezone):null;
export function renderTemplate(value,context,depth=0){
 if(depth>15)fail(400,'TEMPLATE_TOO_DEEP','参数模板层级过深');
 function resolve(key){const segments=key.trim().split('.');if(segments.some(k=>!/^\w+$/.test(k)||['__proto__','constructor','prototype'].includes(k)))fail(400,'INVALID_TEMPLATE','模板变量不正确');let out=context;for(const k of segments){if(!out||typeof out!=='object'||!Object.hasOwn(out,k))fail(400,'TEMPLATE_VALUE_MISSING','缺少模板变量：'+key);out=out[k];}return out;}
 if(typeof value==='string'){const exact=value.match(/^\{\{\s*([^{}]+?)\s*\}\}$/);if(exact)return structuredClone(resolve(exact[1]));return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g,(_,key)=>{const out=resolve(key);return typeof out==='object'?JSON.stringify(out):String(out??'');});}
 if(Array.isArray(value))return value.map(x=>renderTemplate(x,context,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,renderTemplate(v,context,depth+1)]));
 return value;
}
