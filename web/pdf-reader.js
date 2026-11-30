const node=id=>document.getElementById(id);
const params=new URLSearchParams(location.search),file=params.get('file'),version=params.get('version');
document.documentElement.dataset.theme=params.get('theme')==='dark'?'dark':'light';
const status=node('status'),number=node('page-number'),surface=node('pages');
let viewer,loading,documentProxy,disposed=false;
const controller=new AbortController();
function failure(message){
 status.hidden=false;status.querySelector('p').textContent=message;node('retry').hidden=false;
}
function controls(){
 const pages=documentProxy?.numPages||0,current=viewer?.currentPageNumber||1;
 number.value=current;number.max=pages;number.disabled=!pages;
 node('page-count').textContent=pages?' / '+pages:'';
 node('previous').disabled=current<=1;node('next').disabled=current>=pages;
 node('fit').disabled=!pages;node('smaller').disabled=!pages||viewer.currentScale<=0.25;node('larger').disabled=!pages||viewer.currentScale>=4;
}
async function open(){
 if(!/^file_[a-zA-Z0-9_-]+$/.test(file||'')||!/^\d+$/.test(version||'')||Number(version)<1)throw new Error('文件地址无效。');
 const base='/vendor/pdfjs/';
 const pdfjs=await import(base+'build/pdf.min.mjs');
 const {PDFViewer,EventBus}=await import(base+'web/pdf_viewer.mjs');
 if(disposed)return;
 pdfjs.GlobalWorkerOptions.workerSrc=base+'build/pdf.worker.min.mjs';
 const bus=new EventBus();
 viewer=new PDFViewer({container:surface,eventBus:bus,removePageBorders:true,annotationMode:pdfjs.AnnotationMode.DISABLE,enableAutoLinking:false,abortSignal:controller.signal});
 bus.on('pagesinit',()=>{viewer.currentScaleValue='page-width';controls();});
 bus.on('pagechanging',controls);bus.on('scalechanging',controls);
 bus.on('pagerendered',({error})=>{if(error){failure('此页无法显示，可重新加载或下载原文件。');return;}status.hidden=true;});
 loading=pdfjs.getDocument({url:'/api/files/'+encodeURIComponent(file)+'/content?version='+version+'&preview=1',isEvalSupported:false,
  cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/'});
 documentProxy=await loading.promise;
 if(!disposed)viewer.setDocument(documentProxy);
}
function jump(){if(!documentProxy)return;const value=Number(number.value);viewer.currentPageNumber=Number.isInteger(value)&&value>=1&&value<=documentProxy.numPages?value:viewer.currentPageNumber;controls();}
number.addEventListener('change',jump);
number.addEventListener('keydown',event=>{if(event.key==='Enter'){jump();surface.focus();}});
node('next').onclick=()=>viewer.currentPageNumber++;node('previous').onclick=()=>viewer.currentPageNumber--;
for(const [id,factor] of [['larger',1.25],['smaller',0.8]])node(id).onclick=()=>{viewer.currentScale=Math.max(0.25,Math.min(4,viewer.currentScale*factor));};
node('fit').onclick=()=>{viewer.currentScaleValue='page-width';};
node('retry').onclick=()=>location.reload();
let lastWidth=surface.clientWidth;
const resize=new ResizeObserver(()=>{const width=surface.clientWidth;if(width!==lastWidth&&documentProxy&&viewer.currentScaleValue==='page-width')viewer.currentScaleValue='page-width';lastWidth=width;});
resize.observe(surface);
window.addEventListener('pagehide',()=>{disposed=true;resize.disconnect();controller.abort();loading?.destroy().catch(()=>{});},{once:true});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&window.parent!==window)window.parent.postMessage('zhiwu:close-pdf',location.origin);});
open().catch(error=>{if(disposed)return;
 const restricted=error.status===401||error.status===403||error.status===404;
 failure(restricted?'文件已不可访问，请确认登录和共享权限。':error.name==='PasswordException'?'这份 PDF 受密码保护，可下载后解锁阅读。':'未能打开这份 PDF，请重试或下载原文件。');
});
