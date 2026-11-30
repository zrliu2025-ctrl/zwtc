// Bound only identity requests; a stalled connection must release the UI for retry.
export function createAuthRequest(request,{timeoutMs=15000}={}){
 return async(path,options={})=>{
  const signal=AbortSignal.timeout(timeoutMs);
  try{return await request(path,{...options,signal});}
  catch(error){if(signal.aborted){const timeout=new Error('连接超时，暂未确认结果，请重试。');timeout.code='REQUEST_TIMEOUT';throw timeout;}throw error;}
 };
}
