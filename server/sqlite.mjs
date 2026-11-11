import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export class SqliteDatabase {
 constructor(filename){if(filename!==':memory:')fs.mkdirSync(path.dirname(path.resolve(filename)),{recursive:true});this.sqlite=new DatabaseSync(filename,{timeout:5000});this.sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');}
 prepare(sql){return new SqliteStatement(this,sql);}
 async batch(statements){this.sqlite.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>s.execute());this.sqlite.exec('COMMIT');return result;}catch(e){this.sqlite.exec('ROLLBACK');throw e;}}
 async exec(sql){this.sqlite.exec(sql);}
 close(){this.sqlite.close();}
}
class SqliteStatement {
 constructor(db,sql,params=[]){this.db=db;this.sql=sql;this.params=params;}
 bind(...params){return new SqliteStatement(this.db,this.sql,params);}
 execute(){const s=this.db.sqlite.prepare(this.sql);if(s.columns().length)return {success:true,results:s.all(...this.params),meta:{changes:Number(this.db.sqlite.prepare('SELECT changes() c').get().c)}};const r=s.run(...this.params);return {success:true,results:[],meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}
 async all(){return this.execute();}
 async first(column){const first=this.execute().results[0]||null;return column&&first?first[column]:first;}
 async run(){return this.execute();}
}
export async function migrate(db,dir=fileURLToPath(new URL('../drizzle/',import.meta.url))){db.sqlite.exec('CREATE TABLE IF NOT EXISTS _local_migrations(name TEXT PRIMARY KEY,applied_at INTEGER NOT NULL)');for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()){if(db.sqlite.prepare('SELECT 1 FROM _local_migrations WHERE name=?').get(file))continue;db.sqlite.exec('BEGIN IMMEDIATE');try{db.sqlite.exec(fs.readFileSync(path.join(dir,file),'utf8'));db.sqlite.prepare('INSERT INTO _local_migrations VALUES(?,?)').run(file,Date.now());db.sqlite.exec('COMMIT');}catch(e){db.sqlite.exec('ROLLBACK');throw e;}}}
