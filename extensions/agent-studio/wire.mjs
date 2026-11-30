// The Worker may only contact its operator-configured endpoint. User-defined
// connections on Node use the existing managed provider's pinned DNS transport.
export function functionRequest(c,{name,parameters,instructions,input}){
 const fn={name,description:'Return the requested structured result',parameters,strict:false};
 const common={model:c.model_name,stream:false};
 if(c.protocol==='responses')return ['/responses',{...common,store:false,max_output_tokens:6000,instructions,input:JSON.stringify(input),tools:[{type:'function',...fn}],tool_choice:{type:'function',name}}];
 if(c.protocol==='chat_completions')return ['/chat/completions',{...common,max_tokens:6000,messages:[{role:'system',content:instructions},{role:'user',content:JSON.stringify(input)}],tools:[{type:'function',function:fn}],tool_choice:{type:'function',function:{name}}}];
 throw Error('接口协议应为 responses 或 chat_completions');
}
export function functionResult(data,name,protocol){
 if(data.error||['incomplete','failed','cancelled'].includes(data.status))throw Error('模型未完成结构化回复');
 const calls=protocol==='responses'?(data.output||[]).filter(x=>x.type==='function_call'):(data.choices?.[0]?.message?.tool_calls||[]).map(x=>x.function);
 if(calls.length!==1||calls[0].name!==name)throw Error('模型未返回所需的工作步骤，请检查模型是否支持函数调用');
 try{return JSON.parse(calls[0].arguments);}catch{throw Error('模型回复格式不完整，请重试');}
}
