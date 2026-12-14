import {openRoomFacts} from './room-facts.mjs';
import {evolutionOwner} from './owner.mjs';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createEvolution} from './evolution.mjs';
import {ownerPageData} from './page-data.mjs';
export function activate(ctx){
 if(typeof ctx.events?.consumeGranted!=='function') throw Error('自进化需要支持组织任务活动订阅的 Workbench；请先更新宿主。');
 const evidence=ctx.use('host.evidence.room'),roomScope=conversationId=>evidence.scope(conversationId);
 const core=ctx.use('host.core.runtime'),runtimeRoot=join(core.runtimeRoot(),'evolution');mkdirSync(runtimeRoot,{recursive:true});const service=createEvolution(core,ctx.use('workbench.memory.runtime'),runtimeRoot,()=>ctx.signal.aborted?[]:ctx.background.organizations());ctx.onDispose(()=>service.close());ctx.provide('workbench.evolution.owner',{roomSettings:()=>roomFacts.settings(roomScope),configureRoom:i=>roomFacts.configure(roomScope(i.conversationId),i),diagnose:i=>roomFacts.localCheck(roomScope(i.conversationId),i),applyCheck:i=>roomFacts.localCheck(roomScope(i.conversationId),i,true),triage:i=>roomFacts.acknowledge(roomScope(i.conversationId),i),reviewList:()=>roomFacts.reviews(roomScope),reviewOutcome:i=>{roomFacts.verify(roomScope(i.conversationId),i);return {saved:true};},bootstrap:()=>ownerPageData(core),request:(input,call)=>{if(call?.role!=='owner'||call.caller!==ctx.declaration.id||!ctx.background.organizations().length)throw Error('历史管理不可用');return evolutionOwner(core,service)(input);}});ctx.provide('workbench.evolution.tools',{
   adopt:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return service.adoptSkill(input,call.taskId,()=>call.signal.throwIfAborted());},
   update:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return service.updateIssue(input.issueId,input,call.taskId);},
  });
 const roomFacts=openRoomFacts(join(ctx.dataRoot(),'neutral-terminal-candidates'));
 ctx.onDispose(core.registerIssueEvidence(scope=>roomFacts.openSuggestions(scope)));
 ctx.provide('workbench.evolution.investigations',{issues:(input,call)=>{
  if(call.role!=='employee'||!call.taskId||!call.workspaceId||!call.conversationId||call.organizationId)throw Error('需要当前工作区员工任务');
  const scope=roomScope(call.conversationId);
  if(!scope||scope.workspaceId!==call.workspaceId)throw Error('本会话没有调查记录访问权');
  call.signal.throwIfAborted();return roomFacts.issues(scope,input.cursor??0);
 }});
 ctx.onDispose(()=>roomFacts.close());
 ctx.onDispose(ctx.events.consumeGranted({topic:'workbench.activity.changed',version:1,scope:'conversation',consumer:'room-terminal-candidates'},roomFacts.accept));
 // Propose one evidence-backed investigation for the next employee. This is
 // an advisory only: it cannot run an engine, change code, retry or publish.
 ctx.onDispose(core.registerContext(scope=>{const evidenceIds=roomFacts.pattern(scope);
  return evidenceIds.length?[{key:'investigation-candidate',items:[{status:'needs-review',recommendation:'先核对最近失败任务是否有共同原因，再决定是否重试；不要据此修改配置。',evidenceIds}]}]:[];
 },scope=>roomFacts.contextRevision(scope)));
 service.startMaintenance();
 service.startModelScheduler(); // Existing organization-only opt-in settings and approvals still apply.
 ctx.onDispose(ctx.events.consumeGranted(
  {topic:'workbench.activity.changed',version:1,consumer:'terminal-roots'},
  frame=>service.acceptActivity(frame)
 ));
}
