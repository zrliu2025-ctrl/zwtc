import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.gif':'image/gif','.bcmap':'application/octet-stream','.icc':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf','.wasm':'application/wasm'};
const pdfRoot=path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

// Register known assets up front. Request paths are never resolved on the filesystem.
export function indexWebFiles(root){
 const files=new Map();
 function register(url,file){
  const type=types[path.extname(file)]||(path.basename(file).startsWith('LICENSE')?'text/plain;charset=utf-8':null);
  if(type)files.set(url,{file,type});
 }
 function visit(directory,prefix){
  for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
   if(entry.name.startsWith('.'))continue;
   const url=prefix+'/'+entry.name,file=path.join(directory,entry.name);
   if(entry.isDirectory())visit(file,url);
   else if(entry.isFile())register(url,file);
  }
 }
 visit(root,'');
 const base='/vendor/pdfjs/';
 for(const name of ['LICENSE','build/pdf.min.mjs','build/pdf.worker.min.mjs','web/pdf_viewer.mjs','web/pdf_viewer.css']){
  register(base+name,path.join(pdfRoot,name));
 }
 for(const folder of ['cmaps','standard_fonts','wasm','iccs','web/images'])visit(path.join(pdfRoot,folder),base+folder);
 if(files.has('/index.html'))files.set('/',files.get('/index.html'));
 return files;
}
