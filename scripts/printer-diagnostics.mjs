import {loadPrinterConfig,createPrinterService,writePrivateJson} from '../extensions/printer/agent.mjs';
import {printerAgentClient} from '../extensions/printer/windows.mjs';
const args=process.argv.slice(2),supported=new Set(['--model','--discover']);if(args.some(a=>!supported.has(a)))throw new Error('参数仅支持 --discover 与 --model');
const config=loadPrinterConfig(),client=config.windows?await printerAgentClient():null;
const service=createPrinterService({config,client}),result=await service.report({text:'检查办公室惠普打印机为什么连接不上。只查询状态，暂不出纸。',discover:args.includes('--discover'),useModel:args.includes('--model')});
await writePrivateJson('.data/printer-agent/diagnostic-result.json',result);
console.log(result.content);console.log('\n报告：.data/printer-agent/diagnostic-result.json');
