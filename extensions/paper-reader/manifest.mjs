export const paperReaderManifest={
 schema_version:'1.0',agent_key:'research.paper-reader',name:'论文阅读小助手',version:'1.0.0',
 description:'阅读本次附上的论文 PDF，或从 arXiv、OpenReview、ACL Anthology 链接读取论文。中文精读、简读和指定问题均可生成带页码与原文依据的 PDF。',
 metadata:{category:'business',icon:'research',color:'#7785a4'},
 capabilities:[{id:'paper.read',name:'阅读论文并生成 PDF',effect:'artifact_write',data_tools:['files.publish_pdf'],
 description:'附一篇论文 PDF 或提供公开论文标识。默认输出完整精读，可指定只要简读或追问公式、图表。PDF 交付到发起会话。',
 input_schema:{type:'object',properties:{text:{type:'string',title:'阅读要求',minLength:1,maxLength:8000}},required:['text'],additionalProperties:false},
 output_schema:{type:'object',properties:{content:{type:'string'},message:{type:'string'},summary:{type:'string'},model:{type:'string'},scope:{type:'string'},sources:{type:'array',items:{type:'object'}},artifacts:{type:'array',items:{type:'object'}}},required:['content','message','summary','model','scope','sources','artifacts'],additionalProperties:false}}]
};
