// Fetch only canonical scholarly endpoints. Private manuscripts are never sent to a search service.
const arxivId='(?:[0-9]{4}\\.[0-9]{4,5}|[a-z.-]+/[0-9]{7})(?:v[0-9]+)?';
const limit=8*1024*1024;
async function fetchBytes(url,signal,fetcher,max=limit){
 const timeout=AbortSignal.timeout(25000);
 const response=await fetcher(url,{signal:signal?AbortSignal.any([signal,timeout]):timeout,redirect:'error',headers:{'User-Agent':'Zhiwu-PaperReader/1.0'}});
 if(!response.ok){await response.body?.cancel();throw new Error('论文来源返回 HTTP '+response.status+'，可以改为附上 PDF。');}
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new Error('论文超过读取大小限制，请上传 8 MB 内的 PDF。');}chunks.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}
export function publicPdf(text){
 const arxiv=text.match(new RegExp('(?:https?://(?:www\\.)?arxiv\\.org/(?:abs|pdf|html)/|arXiv\\s*:\\s*|10\\.48550/arXiv\\.)('+arxivId+')(?![a-z0-9])','i'));
 if(arxiv)return 'https://arxiv.org/pdf/'+arxiv[1];
 const acl=text.match(/https?:\/\/aclanthology\.org\/([a-z\d][a-z\d.-]+?)(?:\.pdf|\/|(?=[\s，。；）)]|$))/i);
 if(acl)return 'https://aclanthology.org/'+acl[1]+'.pdf';
 const review=text.match(/https?:\/\/openreview\.net\/(?:forum|pdf)\?id=([a-z\d_-]+)/i);
 if(review)return 'https://openreview.net/pdf?id='+review[1];
 return null;
}
export async function resolvePaper(job,ctx,fetcher=fetch){
 const files=job.files||[],text=job.input.text;
 if(files.length){if(files.length!==1||!files[0].name.toLowerCase().endsWith('.pdf'))throw new Error('请在一次消息中附上一篇 PDF 论文。');
  const f=files[0],bytes=Buffer.from(await ctx.downloadFile(f.id));
  return {bytes,label:f.name+' · v'+f.version,file:f};
 }
 const url=publicPdf(text);
 if(url)return {bytes:await fetchBytes(url,ctx.signal,fetcher),label:url};
 const doi=text.match(/\b10\.\d{4,9}\/[a-z0-9./_():;-]+/i)?.[0].replace(/[.,;]+$/,'');
 const title=text.match(/(?:公开检索|检索公开论文)[：:]\s*(.+)/)?.[1]?.trim();
 if(!doi&&!title)throw new Error('请在 @ 消息中附上论文 PDF，或提供 arXiv、OpenReview、ACL 链接、DOI，或输入“公开检索：论文完整标题”。');
 const root='https://api.crossref.org/works',urlMeta=doi?root+'/'+encodeURIComponent(doi):root+'?rows=3&query.bibliographic='+encodeURIComponent(title);
 const metadata=JSON.parse((await fetchBytes(urlMeta,ctx.signal,fetcher,512*1024)).toString()).message;
 const norm=s=>s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');
 const matches=doi?[metadata]:(metadata.items||[]).filter(item=>norm(item.title?.[0]||'')===norm(title));
 if(matches.length!==1)throw new Error('无法唯一确定论文版本，请附上 PDF 或 DOI。');
 const item=matches[0],pdf=[item.URL,...(item.link||[]).map(link=>link.URL)].map(v=>publicPdf(String(v))).find(Boolean);
 if(pdf)return {bytes:await fetchBytes(pdf,ctx.signal,fetcher),label:pdf};
 const abstract=item.abstract?.replace(/<[^>]+>/g,' ').trim();
 if(!abstract)throw new Error('已定位到论文，但来源没有提供可读全文或摘要。请附上该版本的 PDF。');
 return {label:'Crossref · DOI '+item.DOI,abstract:{title:item.title?.[0]||'',authors:(item.author||[]).map(a=>[a.given,a.family].filter(Boolean).join(' ')).join(', '),text:abstract.slice(0,20000)}};
}
