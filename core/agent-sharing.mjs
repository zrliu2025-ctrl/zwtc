import {fail,rows,statement} from './util.mjs';

// Internal SQL expressions used with a previously authenticated workspace member.
export const memberGrantSql=(alias,principal='?')=>`(${alias}.scope='members' AND EXISTS(SELECT 1 FROM agent_member_grants mg WHERE mg.agent_id=${alias}.id AND mg.user_id=${principal}))`;
export const agentVisibilitySql=`(a.owner_id=? OR a.scope='team' OR ${memberGrantSql('a')} OR (a.scope='groups' AND EXISTS(SELECT 1 FROM agent_grants g JOIN conversation_members cm ON cm.conversation_id=g.conversation_id WHERE g.agent_id=a.id AND cm.principal_id=?)))`;

export function agentSharingService(db,sharingGroups){
 async function validateSharing(owner,wid,access){
  if(!access||typeof access!=='object')fail(400,'INVALID_SCOPE','请选择谁可以使用这个 Agent。');
  const {scope,groups=[],member_ids=[]}=access;
  if(scope!=='members')return {scope,groups:await sharingGroups(owner,wid,scope,groups),member_ids:[]};
  if(!Array.isArray(member_ids)||!member_ids.length||member_ids.length>100||member_ids.some(id=>typeof id!=='string'||id===owner))
   fail(400,'INVALID_AUDIENCE','请选择 1 到 100 位其他频道成员。');
  const ids=[...new Set(member_ids)];
  const eligible=await rows(db,`SELECT m.user_id FROM workspace_members m JOIN principals p ON p.id=m.user_id WHERE m.workspace_id=? AND p.kind='human' AND m.user_id IN (${ids.map(()=>'?').join(',')})`,wid,...ids);
  if(eligible.length!==ids.length)fail(400,'INVALID_AUDIENCE','所选成员不在当前频道，请重新选择。');
  return {scope,groups:[],member_ids:ids};
 }
 async function getSharing(agent){
  const groups=agent.scope==='groups'?await rows(db,'SELECT conversation_id FROM agent_grants WHERE agent_id=?',agent.id):[];
  const members=agent.scope==='members'?await rows(db,'SELECT user_id FROM agent_member_grants WHERE agent_id=?',agent.id):[];
  return {scope:agent.scope,groups:groups.map(g=>g.conversation_id),member_ids:members.map(m=>m.user_id)};
 }
 function grantStatements(aid,sharing,replace=false){
  return [
   ...(replace?[statement(db,'DELETE FROM agent_grants WHERE agent_id=?',[aid]),statement(db,'DELETE FROM agent_member_grants WHERE agent_id=?',[aid])]:[]),
   ...sharing.groups.map(cid=>statement(db,'INSERT INTO agent_grants(agent_id,conversation_id) VALUES(?,?)',[aid,cid])),
   ...sharing.member_ids.map(uid=>statement(db,'INSERT INTO agent_member_grants(agent_id,user_id) VALUES(?,?)',[aid,uid]))
  ];
 }
 return {validateSharing,getSharing,grantStatements};
}
