import {runAgent} from '../sdk/agent.mjs';
await runAgent({handlers:{'text.statistics':async({text},ctx)=>{await ctx.progress({percent:30,message:'独立 Agent 正在处理文本'});const characters=[...text].length,lines=text.split(/\r?\n/).length;await ctx.progress({percent:90,message:'文本统计完成，正在回传结果'});return {characters,lines,summary:`独立 Agent 统计完成：${characters} 个字符，${lines} 行。`};}}});
