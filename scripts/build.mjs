import {indexWebFiles} from '../server/web-files.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {build} from 'esbuild';
const project=path.resolve(import.meta.dirname,'..');
const assets={};for(const [url,{file,type}] of indexWebFiles(path.join(project,'web'))){const binary=!type.startsWith('text/')&&type!=='image/svg+xml';assets[url]={type,encoding:binary?'base64':'utf8',content:fs.readFileSync(file,binary?'base64':'utf8')};}
fs.writeFileSync(path.join(project,'server/generated-assets.mjs'),'export const assets='+JSON.stringify(assets)+';\n');
fs.rmSync(path.join(project,'dist'),{recursive:true,force:true});
fs.mkdirSync(path.join(project,'dist/server'),{recursive:true});fs.mkdirSync(path.join(project,'dist/.openai'),{recursive:true});
await build({entryPoints:[path.join(project,'server/worker.mjs')],outfile:path.join(project,'dist/server/index.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',minify:false});
const hosting=JSON.parse(fs.readFileSync(path.join(project,'.openai/hosting.json'),'utf8'));if(hosting.static||hosting.d1!=='DB')throw new Error('Worker requires d1 DB and no static hosting entry');fs.writeFileSync(path.join(project,'dist/.openai/hosting.json'),JSON.stringify(hosting,null,2)+'\n');
console.log('Built portable API core and browser client into dist/server/index.js');
