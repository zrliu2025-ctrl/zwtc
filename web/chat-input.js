// Match complete display names so @ calls, highlights, and recipient chips agree.
// Names may contain spaces. A longer name takes precedence over its prefix.
export function findAgentMentions(text, agents) {
 const candidates=agents.filter(a=>a.name).slice().sort((a,b)=>b.name.length-a.name.length);
 const found=[];
 for(let start=text.indexOf('@');start>=0;start=text.indexOf('@',start+1)){
  if(start>0&&!/[\s（(]/u.test(text[start-1]))continue;
  const agent=candidates.find(a=>text.startsWith(a.name,start+1)&&
   (start+1+a.name.length===text.length||/[\s，。！？；：、,.!?;:()[\]{}）]/u.test(text[start+1+a.name.length])));
  if(agent){const end=start+1+agent.name.length;found.push({agent,start,end});start=end-1;}
 }
 return found;
}

export function withoutAgentMentions(text, agents, catalog=agents) {
 const selected=new Set(agents.map(a=>a.id));
 const matches=findAgentMentions(text,catalog).filter(m=>selected.has(m.agent.id));
 for(const match of matches.slice().reverse())text=text.slice(0,match.start)+text.slice(match.end);
 return text.trim();
}
