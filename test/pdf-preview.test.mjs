import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficeUI} from '../web/office-ui.js';
import {renderOfficeTeamLinks} from '../web/office-team-ui.js';

test('PDF 成果默认打开当前版本，文件管理和下载是独立动作',async t=>{
 const doc={id:'file_report',name:'报告.pdf',current_version:2,version:{mime:'application/pdf',size:100},owned:true,scope:'groups'};
 const modal={type:'office-file-detail',doc};
 const state={S:{chats:[]},ui:{modal}};
 const ui=createOfficeUI({
  getState:()=>state,esc:String,icon:()=>'',render:()=>{},
  btn:(label,action)=>`<button data-action="${action}">${label}</button>`,
  shell:(title,body,footer,wide,css,actions)=>({title,body,footer,css,actions})
 });
 globalThis.document={documentElement:{dataset:{theme:'dark'}}};
 t.after(()=>{delete globalThis.document;});
 const read=ui.modal(modal);
 assert.equal(read.css,'pdf-reading-dialog');
 assert.match(read.body,/src="\/pdf-reader.html\?file=file_report&version=2&theme=dark"/);
 assert.match(read.actions,/href="\/api\/files\/file_report\/content\?version=2" download/);
 assert.match(read.actions,/office-file-share/);
 await ui.action('office-file-info',{});
 assert.match(ui.modal(modal).body,/版本记录/);
 assert.match(ui.modal(modal).body,/返回预览/);
 await ui.action('office-file-preview',{});
 doc.owned=false;
 assert.equal(ui.modal(modal).css,'pdf-reading-dialog');
 assert.doesNotMatch(ui.modal(modal).actions,/office-file-share|office-file-version/);
 doc.version.mime='text/plain';
 assert.doesNotMatch(ui.modal(modal).body,/pdf-reading-frame/);
});

test('群聊的 PDF 成果标为预览并使用受权限控制的文件入口',()=>{
 const links=renderOfficeTeamLinks({sources:[],artifacts:[{id:'file_report',name:'报告.PDF'}]},{esc:String,icon:()=>''});
 assert.match(links,/data-action="office-file" data-id="file_report"/);
 assert.match(links,/预览 PDF/);
});
