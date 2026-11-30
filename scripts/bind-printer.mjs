import {createPrinterAdapter,localPrinterUri} from '../extensions/printer/native.mjs';
import {loadPrinterConfig,writePrivateJson} from '../extensions/printer/agent.mjs';
const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--uri')throw new Error('用法：node scripts/bind-printer.mjs --uri ipp://<打印机IP>/ipp/print');
const uri=localPrinterUri(args[1]),status=await createPrinterAdapter().query(uri);if(!/HP|Hewlett.?Packard/i.test(status.model))throw new Error('设备返回的型号不属于惠普，未绑定；请确认是否为目标打印机。');
await writePrivateJson(loadPrinterConfig().deviceFile,{uri,model:status.model,selectedAt:new Date().toISOString(),source:'explicit-local-binding'});console.log(JSON.stringify({bound:true,uri,model:status.model,state:status.state,printingPermitted:false},null,2));
