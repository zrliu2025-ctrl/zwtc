const labels={private:'仅自己',team:'当前频道',members:'指定成员',groups:'指定群聊'};
export const audienceLabel=scope=>labels[scope]||'仅自己';

export function memberPicker(state,selected,esc,disabled=false){
 const people=(state.users||[]).filter(p=>p.role&&p.id!==state.user?.id);
 if(!people.length)return '<p class="audience-empty">当前频道还没有其他成员。邀请伙伴加入后，即可在这里选择。</p>';
 return `<div class="audience-members" role="group" aria-label="选择频道成员">${people.map(p=>
  `<label><input type="checkbox" id="audience-member-${esc(p.id)}" data-audience-member="${esc(p.id)}" ${selected.includes(p.id)?'checked':''} ${disabled?'disabled':''}><span>${esc(p.name)}</span></label>`
 ).join('')}</div>`;
}
export function toggleRecipient(ids,el){
 const selected=new Set(ids);
 if(el.checked)selected.add(el.dataset.audienceMember);else selected.delete(el.dataset.audienceMember);
 return [...selected];
}
