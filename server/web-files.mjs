import fs from 'node:fs';
import path from 'node:path';

const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'text/javascript;charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};

// Index files beneath web/ rather than resolving user-supplied filesystem paths.
// Shared by the local server and the portable build so assets stay in sync.
export function indexWebFiles(root){
 const files=new Map();
 function visit(directory,prefix=''){
  for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
   if(entry.name.startsWith('.'))continue;
   const relative=prefix+entry.name,file=path.join(directory,entry.name);
   if(entry.isDirectory())visit(file,relative+'/');
   else if(entry.isFile()&&types[path.extname(entry.name)])files.set('/'+relative,{file,type:types[path.extname(entry.name)]});
  }
 }
 visit(root);if(files.has('/index.html'))files.set('/',files.get('/index.html'));
 return files;
}
