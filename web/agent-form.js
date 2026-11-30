// The visual editor produces the same Manifest contract as an imported Agent.
const copy=value=>structuredClone(value);
const field=(key='text',label='任务内容')=>({key,label,type:'longtext',required:true,description:'',choices:''});
export const newCapability=(index=1)=>({id:'capability.'+index,name:'',description:'',effect:'read',input:[field()],output:[field('content','处理结果')]});
export const newAgentDraft=()=>({name:'',key:'agent.local-'+Date.now().toString(36),description:'',category:'business',version:'1.0.0',capabilities:[newCapability()]});
const identifier=/^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/;
const allowedTypes=new Set(['string','longtext','number','integer','boolean','object','array']);
export function fieldsSchema(fields,label){
 const seen=new Set(),properties=[];
 for(const f of fields){
  const key=f.key.trim();
  if(!identifier.test(key)||['constructor','prototype','__proto__'].includes(key))throw new Error(label+'参数标识需以字母开头，只能包含字母、数字、点、下划线或短横线');
  if(seen.has(key))throw new Error(label+'参数标识不能重复：'+key);seen.add(key);
  if(!allowedTypes.has(f.type))throw new Error('不支持的参数类型');
  const prop={type:f.type==='longtext'?'string':f.type,title:f.label.trim()||key};
  if(f.description.trim())prop.description=f.description.trim();
  if(f.type==='longtext'){prop.maxLength=16000;if(f.required)prop.minLength=1;}
  if(f.type==='string'&&f.choices?.trim())prop.enum=[...new Set(f.choices.split('\n').map(v=>v.trim()).filter(Boolean))];
  if(f.type==='array')prop.items={type:'string'};
  properties.push([key,prop]);
 }
 return {type:'object',properties:Object.fromEntries(properties),required:fields.filter(f=>f.required).map(f=>f.key.trim()),additionalProperties:false};
}
export function validateAgentBasics(draft){
 if(!draft.name.trim()||draft.name.trim().length>32||/[@\r\n]/.test(draft.name))throw new Error('请输入 1–32 个字符的 Agent 名称，不包含 @ 或换行');
 if(!/^[a-z][a-z0-9_.-]{1,79}$/.test(draft.key.trim()))throw new Error('Agent 标识需以小写字母开头，包含 2–80 位小写字母、数字、点、下划线或短横线');
 if(!/^\d+\.\d+\.\d+$/.test(draft.version.trim()))throw new Error('版本号格式应为 1.0.0');
 if(draft.description.length>2000)throw new Error('简介不能超过 2000 个字符');
}
export function buildAgentManifest(draft){
 validateAgentBasics(draft);
 if(!draft.capabilities.length||draft.capabilities.length>16)throw new Error('请配置 1–16 项能力');
 const seen=new Set();
 const capabilities=draft.capabilities.map((cap,index)=>{
  if(!cap.name.trim()||cap.name.trim().length>80)throw new Error('请填写第 '+(index+1)+' 项能力的名称（最多 80 个字符）');
  if(!identifier.test(cap.id.trim()))throw new Error('能力标识需以字母开头，最多 80 个字符');
  if(seen.has(cap.id.trim()))throw new Error('能力标识不能重复');seen.add(cap.id.trim());
  if(!['read','artifact_write','external_write'].includes(cap.effect))throw new Error('请选择正确的执行类型');
  const platformActions=cap.platformActions||[],dataTools=cap.dataTools||[];
  if(dataTools.some(k=>!['conversation.read','files.search','files.read','files.create','files.publish_pdf','knowledge.index','knowledge.search','work_items.read','work_items.create'].includes(k))||cap.effect==='read'&&dataTools.some(k=>['files.create','files.publish_pdf','knowledge.index','work_items.create'].includes(k)))throw new Error('数据工具声明需要合法的工具名称与执行类型，请在 Manifest 模式核对');
  if(platformActions.length&&(cap.effect==='read'||platformActions.some(k=>!['conversation.create','conversation.invite_agents','task.dispatch'].includes(k))))throw new Error('平台操作声明需要合法的操作名称与写入类型，请在 Manifest 模式核对');
  return {id:cap.id.trim(),name:cap.name.trim(),description:cap.description.trim(),effect:cap.effect,...(platformActions.length?{platform_actions:[...platformActions]}:{}),...(dataTools.length?{data_tools:[...dataTools]}:{}),input_schema:fieldsSchema(cap.input,'输入'),output_schema:fieldsSchema(cap.output,'返回')};
 });
 const icons={personal:'agents',model:'spark',business:'agents',device:'printer'};
 return {schema_version:'1.0',agent_key:draft.key.trim(),name:draft.name.trim(),description:draft.description.trim(),version:draft.version.trim(),metadata:{category:draft.category,icon:icons[draft.category]||'agents',color:'#6b96d8'},capabilities};
}

// Only round-trip schemas exactly representable by the form. Complex imports
// remain in JSON mode so publishing a version never silently drops constraints.
export function draftFromManifest(manifest){
 try{
  const draft={name:manifest.name,key:manifest.agent_key,description:manifest.description||'',category:manifest.metadata?.category||'business',version:manifest.version,capabilities:manifest.capabilities.map(cap=>({id:cap.id,name:cap.name,description:cap.description||'',effect:cap.effect||'read',platformActions:copy(cap.platform_actions||[]),dataTools:copy(cap.data_tools||[]),input:[],output:[]}))};
  for(let i=0;i<manifest.capabilities.length;i++)for(const [side,schema]of [['input',manifest.capabilities[i].input_schema],['output',manifest.capabilities[i].output_schema]]){
   if(schema.type!=='object'||schema.additionalProperties!==false||Object.keys(schema).some(k=>!['type','properties','required','additionalProperties'].includes(k)))return null;
   for(const [key,prop]of Object.entries(schema.properties||{})){
    if(Object.keys(prop).some(k=>!['type','title','description','enum','maxLength','minLength','items'].includes(k)))return null;
    const f={key,label:prop.title||key,type:prop.type==='string'&&prop.maxLength===16000?'longtext':prop.type,required:!!schema.required?.includes(key),description:prop.description||'',choices:prop.enum?.join('\n')||''};
    draft.capabilities[i][side].push(f);
   }
   const expected=fieldsSchema(draft.capabilities[i][side],side),canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
   for(const [key,prop]of Object.entries(schema.properties||{}))if(prop.title===undefined&&expected.properties[key].title===key)delete expected.properties[key].title;
   if(JSON.stringify(canonical(expected))!==JSON.stringify(canonical(schema)))return null;
  }
  // Preserve category, icon, color, and any identity metadata on form publication.
  draft.original=copy(manifest);return draft;
 }catch{return null;}
}
export function manifestFromDraft(draft){const manifest=buildAgentManifest(draft);if(draft.original)manifest.metadata={...draft.original.metadata,category:draft.category};return manifest;}
