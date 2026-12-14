import {join} from 'node:path';
import {openRoomFacts} from './room-facts.mjs';
import {memoryOwner} from './owner.mjs';
import {createMemory} from './memory.mjs';
export function activate(ctx){
 const evidence=ctx.use('host.evidence.room'),roomScope=conversationId=>evidence.scope(conversationId);
 const core=ctx.use('host.core.runtime'),granted=organizationId=>!ctx.signal.aborted&&ctx.background.organizations().includes(organizationId),methods=createMemory(core,granted),store=core.memory(),work=core.work(),retrieval=new methods.MemoryRetrieval(store,work,core.embeddings()),index=new methods.MemoryIndexWorker(retrieval,()=>core.runner().isIdle());
 ctx.onDispose(()=>index.close());
 const runtime={
  task:(taskId,messageId)=>{const task=new methods.TaskMemory(store,work,taskId,messageId);return Object.fromEntries(['allowed','sourcesAvailable','search','read','readSource','maintain'].map(name=>[name,(...args)=>{task.context();return task[name](...args);}]))},
  sourcesAvailable:entry=>methods.memorySourcesAvailable(store,work,entry),
  helpers:()=>({memoryHash:methods.memoryHash,isLeaderReviewTask:methods.isLeaderReviewTask,explicitLongTermPreference:methods.explicitLongTermPreference}),retrieval:()=>retrieval,settings:()=>retrieval.settings
 };
 const roomFacts=openRoomFacts(join(ctx.dataRoot(),'neutral-terminal-evidence'));ctx.onDispose(()=>roomFacts.close());
 ctx.onDispose(ctx.events.consumeGranted({topic:'workbench.activity.changed',version:1,scope:'conversation',consumer:'room-terminal-evidence'},roomFacts.accept));
 ctx.onDispose(core.registerContext(scope=>{const items=roomFacts.recent(scope);const sources=roomFacts.pattern(scope);const notes=roomFacts.confirmed(scope),confirmed=notes.filter(n=>n.kind==='method'),preferences=notes.filter(n=>n.kind==='preference');const publicMethods=roomFacts.received(scope,roomScope);return [...(preferences.length?[{key:'confirmed-preferences',items:preferences}]:[]),...(publicMethods.length?[{key:'shared-public-methods',items:publicMethods}]:[]),...(confirmed.length?[{key:'confirmed-methods',items:confirmed}]:[]),...(items.length?[{key:'task-outcomes',items}]:[]),...(sources.length?[{key:'recent-failure-pattern',items:[{observation:'本会话最近至少两个不同任务失败；原因尚未核实。',evidenceIds:sources}]}]:[])];},scope=>roomFacts.boundary(scope,roomScope)));
 ctx.provideNative('workbench.memory.runtime',{helpers:runtime.helpers,retrieval:runtime.retrieval,settings:runtime.settings,contracts:()=>ctx.declaration.tools.map(tool=>({name:tool.id,description:tool.description??tool.label,inputSchema:tool.inputSchema}))});
 ctx.provide('workbench.memory.owner',{roomShare:input=>{roomFacts.share(roomScope,input);return {saved:true};},roomList:()=>roomFacts.catalogue(roomScope),roomReview:input=>{const scope=roomScope(input.conversationId);if(!scope)throw Error('当前会话无有效授权');roomFacts.review(scope,input);return {saved:true};},bootstrap:()=>({engines:core.engines().list(),organizations:core.catalog().listOrganizations()}),request:memoryOwner(core,runtime)});
 ctx.provide('workbench.memory.confirmed',{search:(input,call)=>{
  if(call.role!=='employee'||!call.taskId||call.organizationId||!call.conversationId||!call.workspaceId)throw Error('需要当前工作区任务');
  const scope=roomScope(call.conversationId);if(!scope||scope.workspaceId!==call.workspaceId)throw Error('未授权读取会话记忆');
  call.signal.throwIfAborted();const query=(input.query??'').trim().toLowerCase();return {entries:roomFacts.confirmed(scope).filter(x=>x.lesson.toLowerCase().includes(query))};
 }});
 ctx.provide('workbench.memory.tools',{
   search:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return retrieval.search(call.taskId,input);},
   read:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return runtime.task(call.taskId).read(input.memoryId);},
   source:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return runtime.task(call.taskId,call.userMessageId).readSource(input.source);},
   maintain:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');return runtime.task(call.taskId).maintain(input,organizationId=>core.maintenance().assert(call.taskId,'memory.write',organizationId));},
   history:(input,call)=>{if(!call.taskId)throw Error('需要员工任务上下文');const task=new methods.TaskMemory(store,work,call.taskId),entry=store.read(input.memoryId);task.context();task.assert(entry);core.maintenance().assert(call.taskId,'diagnosis.read',entry.organizationId??undefined);const rows=store.revisions(entry.id),cursor=input.cursor??0;return {memoryId:entry.id,revisions:rows.slice(cursor,cursor+5),nextCursor:rows.length>cursor+5?cursor+5:null};}
 });
 index.start();
}
