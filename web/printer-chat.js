// Prefer the original read capability for device questions. All other requests
// go to the planner, which can answer or ask a question without submitting paper.
export function isPrintStatusQuestion(text){
 const value=String(text||'').trim();
 return /^(?:请|帮我|麻烦|想)?(?:查询|查一下|查查|查看|看看)?(?:一下)?(?:上次|这次|刚才|上一笔|上一个)?(?:的)?(?:打印结果|打印作业(?:的)?(?:结果|状态)|打印(?:好了吗|完了吗)|打出来了吗)(?:[？?。！!\s]|$)/.test(value);
}
export function printerChatCapability(agent,text){
 const print=agent.capabilities.find(c=>c.id==='printer.print');
 if(!print)return agent.capabilities[0];
 if(isPrintStatusQuestion(text)||/打印结果|作业编号|(?:上次|刚才|上一笔|上一个).*(?:作业|打印).*(?:状态|完成|结果)/.test(text))return print;
 const read=/状态|在线|碳粉|墨粉|耗材|排队|队列|故障|离线|墨量|余量|空闲|就绪|卡纸|status|toner/i.test(text);
 const output=/打印(?!机|状态|队列|结果)|打出来|[横竖纵]着打|打[一两二三四五\d]+[份张]|出[一两二三四五\d]+[份张]|\bprint\b/i.test(text);
 return read&&!output?agent.capabilities[0]:print;
}
