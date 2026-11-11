import {DatabaseSync} from 'node:sqlite';
import {mkdir,copyFile,readFile,writeFile,chmod,stat,access} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function absent(path){try{await access(path);throw new Error('目标已经存在，请使用新的目录：'+path);}catch(e){if(e.code!=='ENOENT')throw e;}}
const storageKey=value=>{if(!/^[a-zA-Z0-9_-]{1,150}$/.test(value))throw new Error('备份含有无效文件标识');return value;};
export async function backup({databasePath,output,fileDirectory=join(dirname(databasePath),'files')}){
 output=resolve(output);await absent(output);await mkdir(output,{recursive:true,mode:0o700});const dbFile=join(output,'zhiwu.sqlite'),db=new DatabaseSync(resolve(databasePath),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(dbFile);}finally{db.close();}await chmod(dbFile,0o600);
 const snapshot=new DatabaseSync(dbFile,{readOnly:true});let versions;try{versions=snapshot.prepare('SELECT storage_key,size,sha256 FROM office_file_versions').all();if(snapshot.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw new Error('数据库完整性校验失败');}finally{snapshot.close();}
 await mkdir(join(output,'files'),{mode:0o700});const files=[];for(const v of versions){const key=storageKey(v.storage_key),bytes=await readFile(join(fileDirectory,key));if(bytes.length!==v.size||sha(bytes)!==v.sha256)throw new Error('文件校验失败：'+key);await copyFile(join(fileDirectory,key),join(output,'files',key));await chmod(join(output,'files',key),0o600);files.push({key,size:v.size,sha256:v.sha256});}
 const manifest={format:'zhiwu-local-backup-v1',created_at:new Date().toISOString(),database_sha256:sha(await readFile(dbFile)),files};await writeFile(join(output,'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});return {output,files:files.length,bytes:(await stat(dbFile)).size};
}
export async function restore({source,output}){
 source=resolve(source);output=resolve(output);await absent(output);const manifest=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));if(manifest.format!=='zhiwu-local-backup-v1')throw new Error('备份格式不正确');const dbFile=join(source,'zhiwu.sqlite');if(sha(await readFile(dbFile))!==manifest.database_sha256)throw new Error('数据库备份校验失败');for(const f of manifest.files){const bytes=await readFile(join(source,'files',storageKey(f.key)));if(bytes.length!==f.size||sha(bytes)!==f.sha256)throw new Error('文件备份校验失败：'+f.key);}
 const db=new DatabaseSync(dbFile,{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('备份数据库关系校验失败');const rows=db.prepare('SELECT storage_key,sha256,size FROM office_file_versions').all();if(rows.length!==manifest.files.length||rows.some(r=>!manifest.files.some(f=>f.key===r.storage_key&&f.size===r.size&&f.sha256===r.sha256)))throw new Error('数据库与文件清单不匹配');}finally{db.close();}
 await mkdir(join(output,'files'),{recursive:true,mode:0o700});await chmod(output,0o700);await copyFile(dbFile,join(output,'zhiwu.sqlite'));await chmod(join(output,'zhiwu.sqlite'),0o600);for(const f of manifest.files){const to=join(output,'files',f.key);await copyFile(join(source,'files',f.key),to);await chmod(to,0o600);}return {output,files:manifest.files.length,databasePath:join(output,'zhiwu.sqlite')};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const [mode,first,second]=process.argv.slice(2);if(!['create','restore'].includes(mode)||!second){console.error('用法：node scripts/backup.mjs create <数据库路径> <新备份目录>\n      node scripts/backup.mjs restore <备份目录> <新的数据目录>');process.exitCode=1;}else try{console.log(JSON.stringify(mode==='create'?await backup({databasePath:first,output:second}):await restore({source:first,output:second}),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
