import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
// Private to this package. Nothing in this buffer schedules inference or runs an external action.
export function openRoomFacts(dir){
 mkdirSync(dir,{recursive:true,mode:0o700});const file=join(dir,'room-activity.sqlite');
 if(existsSync(file)){const old=new DatabaseSync(file,{readOnly:true});try{if(old.prepare('PRAGMA user_version').get().user_version!==2)throw Error('Unsupported private room database schema');}finally{old.close();}}
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS terminal_facts (conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,task TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(conversation,epoch,event)) STRICT');
 const put=db.prepare('INSERT OR IGNORE INTO terminal_facts VALUES(?,?,?,?,?)');
 const list=db.prepare('SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? ORDER BY rowid DESC LIMIT 8');
 function accept(frame){
  const {conversationId:cid,grantEpoch:epoch}=frame;
  if(!cid||!epoch||frame.organizationId||frame.type==='reset')throw Error('本会话任务事实需要恢复；不推进游标');
  if(frame.type==='snapshot')return;
  if(frame.type!=='changed'||!Array.isArray(frame.records)||frame.records.some(r=>!r||r.conversationId!==cid||r.organizationId||!r.id||!r.taskId))throw Error('非当前会话的任务事实');
  db.exec('BEGIN');try{
   for(const r of frame.records)if(r.kind==='run.finished'&&['completed','failed','cancelled'].includes(r.taskStatus))put.run(cid,epoch,r.id,r.taskId,r.taskStatus);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 // Never infer a root cause or durable preference from status alone. Use only
 // the newest outcome of each distinct task, within this conversation and grant.
 function pattern({conversationId,grantEpoch}){
  const events=list.all(conversationId,grantEpoch),seen=new Set(),failed=[];
  for(const e of events){if(seen.has(e.taskId))continue;seen.add(e.taskId);
   if(e.status!=='failed')break;failed.push(e.evidenceId);if(failed.length===3)break;}
  return failed.length>=2?failed:[];
 }
 db.exec('CREATE TABLE IF NOT EXISTS confirmed_methods(conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,lesson TEXT NOT NULL,conditions TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(conversation,epoch,event)) STRICT');
 db.exec('CREATE TABLE IF NOT EXISTS memory_revisions(conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,revision INTEGER NOT NULL,lesson TEXT NOT NULL,conditions TEXT NOT NULL,kind TEXT NOT NULL,proposal TEXT,PRIMARY KEY(conversation,epoch,event,revision)) STRICT');
 db.exec("CREATE TABLE IF NOT EXISTS owner_preferences(conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(conversation,epoch,event)) STRICT");
 const marked=(room,epoch,event)=>Boolean(db.prepare("SELECT 1 FROM owner_preferences WHERE conversation=? AND epoch=? AND event=?").get(room,epoch,event));
 const confirmed=({conversationId,grantEpoch})=>db.prepare('SELECT event AS evidenceId,lesson,conditions,revision FROM confirmed_methods WHERE conversation=? AND epoch=? AND lesson!=? ORDER BY revision DESC,event LIMIT 8').all(conversationId,grantEpoch,'').map(r=>({...r,kind:marked(conversationId,grantEpoch,r.evidenceId)?'preference':'method'}));
 function review(scope,{evidenceId,lesson,conditions='',revision,grantEpoch,kind='method',proposal=null}){
  const {conversationId:cid,grantEpoch:epoch}=scope;
  if(epoch!==grantEpoch)throw Error('授权已改变，请刷新');
  if(!['preference','method'].includes(kind)||typeof evidenceId!=='string'||typeof lesson!=='string'||lesson.length>500||typeof conditions!=='string'||conditions.length>500||!Number.isSafeInteger(revision)||revision<0)throw Error('无效的会话经验');
  if(!db.prepare('SELECT 1 FROM terminal_facts WHERE conversation=? AND epoch=? AND event=?').get(cid,epoch,evidenceId))throw Error('证据不属于当前授权');
  const old=db.prepare('SELECT revision,lesson,conditions FROM confirmed_methods WHERE conversation=? AND epoch=? AND event=?').get(cid,epoch,evidenceId);
  if((old?.revision??0)!==revision)throw Error('经验已改变，请刷新');
  if(lesson.trim()&&!old?.lesson&&confirmed(scope).length>=8)throw Error('每个会话最多保留八条已确认经验，请先撤回一条');
  db.exec('BEGIN');try{
  db.prepare('INSERT INTO confirmed_methods VALUES(?,?,?,?,?,?) ON CONFLICT(conversation,epoch,event) DO UPDATE SET lesson=excluded.lesson,conditions=excluded.conditions,revision=excluded.revision').run(cid,epoch,evidenceId,lesson.trim(),conditions.trim(),revision+1);
  db.prepare('INSERT INTO memory_revisions VALUES(?,?,?,?,?,?,?,?)').run(cid,epoch,evidenceId,revision+1,lesson.trim(),conditions.trim(),kind,proposal);
  if(lesson.trim()&&kind==='preference')db.prepare('INSERT OR IGNORE INTO owner_preferences VALUES(?,?,?)').run(cid,epoch,evidenceId);else db.prepare('DELETE FROM owner_preferences WHERE conversation=? AND epoch=? AND event=?').run(cid,epoch,evidenceId);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 }
 // Only fixed, public, non-domain methods can cross workspaces. Neither the
 // source note nor its identifiers are included in the receiving context.
 const methods=new Map([['verify-input','开始前核对输入材料的版本。'],['check-result','完成后用可观察的结果核对验收条件。']]);
 db.exec('CREATE TABLE IF NOT EXISTS method_shares(source TEXT NOT NULL,source_epoch TEXT NOT NULL,event TEXT NOT NULL,revision INTEGER NOT NULL,dest TEXT NOT NULL,dest_epoch TEXT NOT NULL,method TEXT NOT NULL,PRIMARY KEY(source,source_epoch,event,dest,dest_epoch)) STRICT');
 function share(scopeFor,input){
  const src=scopeFor(input.conversationId),dest=scopeFor(input.destination);
  if(!src||!dest||src.workspaceId===dest.workspaceId||src.grantEpoch!==input.grantEpoch||dest.grantEpoch!==input.destinationEpoch)throw Error('请选择两个已授权的不同工作区');
  const row=db.prepare('SELECT lesson,revision FROM confirmed_methods WHERE conversation=? AND epoch=? AND event=?').get(src.conversationId,src.grantEpoch,input.evidenceId);
  if(marked(src.conversationId,src.grantEpoch,input.evidenceId)||!row?.lesson||row.revision!==input.revision)throw Error('只接受当前已确认的证据');
  if(input.method===null){db.prepare('DELETE FROM method_shares WHERE source=? AND source_epoch=? AND event=? AND dest=? AND dest_epoch=?').run(src.conversationId,src.grantEpoch,input.evidenceId,dest.conversationId,dest.grantEpoch);return;}
  if(!methods.has(input.method))throw Error('仅允许预定义的公开方法');
  db.prepare('INSERT INTO method_shares VALUES(?,?,?,?,?,?,?) ON CONFLICT(source,source_epoch,event,dest,dest_epoch) DO UPDATE SET revision=excluded.revision,method=excluded.method').run(src.conversationId,src.grantEpoch,input.evidenceId,row.revision,dest.conversationId,dest.grantEpoch,input.method);
 }
 function received(scope,scopeFor){
  const rows=db.prepare('SELECT s.source,s.source_epoch,s.method FROM method_shares s JOIN confirmed_methods n ON n.conversation=s.source AND n.epoch=s.source_epoch AND n.event=s.event AND n.revision=s.revision WHERE s.dest=? AND s.dest_epoch=?').all(scope.conversationId,scope.grantEpoch);
  return [...new Set(rows.filter(x=>scopeFor(x.source)?.grantEpoch===x.source_epoch&&methods.has(x.method)).map(x=>x.method))].sort().map(method=>({method,lesson:methods.get(method)}));
 }
 function catalogue(scopeFor){
  return db.prepare('SELECT DISTINCT conversation FROM terminal_facts').all().flatMap(({conversation})=>{
   const scope=scopeFor(conversation);if(!scope)return [];
   return db.prepare('SELECT f.event AS evidenceId,f.task AS taskId,f.status,COALESCE(n.lesson,?) AS lesson,COALESCE(n.conditions,?) AS conditions,COALESCE(n.revision,0) AS revision FROM terminal_facts f LEFT JOIN confirmed_methods n USING(conversation,epoch,event) WHERE f.conversation=? AND f.epoch=? ORDER BY (n.lesson IS NOT NULL AND n.lesson!=?) DESC,f.rowid DESC LIMIT 32').all('','',conversation,scope.grantEpoch,'').map(r=>({...r,kind:marked(conversation,scope.grantEpoch,r.evidenceId)?'preference':'method',conversationId:conversation,grantEpoch:scope.grantEpoch}));
  });
 }
 // A proposal is private until its exact source revision is reviewed by the owner.
 db.exec('CREATE TABLE IF NOT EXISTS memory_proposals(id TEXT PRIMARY KEY,conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,revision INTEGER NOT NULL,job TEXT NOT NULL,observation TEXT NOT NULL,basis TEXT,discarded INTEGER NOT NULL DEFAULT 0) STRICT');
 function source(scope,event){
  const key=[scope.conversationId,scope.grantEpoch,event],fact=db.prepare('SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? AND event=?').get(...key);
  if(!fact)throw Error('证据不属于当前授权');
  return {...fact,revision:db.prepare('SELECT revision FROM confirmed_methods WHERE conversation=? AND epoch=? AND event=?').get(...key)?.revision??0};
 }
 function revisions(scope,event){source(scope,event);return db.prepare('SELECT revision,lesson,conditions,kind,proposal FROM memory_revisions WHERE conversation=? AND epoch=? AND event=? ORDER BY revision DESC LIMIT 50').all(scope.conversationId,scope.grantEpoch,event);}
 function rememberProposal(scope,id,event,revision,job,observation,basis=null){db.prepare('INSERT OR IGNORE INTO memory_proposals(id,conversation,epoch,event,revision,job,observation,basis) VALUES(?,?,?,?,?,?,?,?)').run(id,scope.conversationId,scope.grantEpoch,event,revision,job,observation,basis===null?null:JSON.stringify(basis));}
 function adopted(id){return !!db.prepare('SELECT 1 FROM memory_revisions WHERE proposal=?').get(id);}
 function discard(scope,id){if(adopted(id))throw Error('候选已经采用');if(!db.prepare('UPDATE memory_proposals SET discarded=1 WHERE id=? AND conversation=? AND epoch=?').run(id,scope.conversationId,scope.grantEpoch).changes)throw Error('候选不可用');}
 function availableForAnalysis(scope){return db.prepare("SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? AND status='completed' ORDER BY rowid DESC LIMIT 64").all(scope.conversationId,scope.grantEpoch).reverse();}
 function automaticProposals(scope){return db.prepare('SELECT id,basis FROM memory_proposals WHERE conversation=? AND epoch=? AND basis IS NOT NULL').all(scope.conversationId,scope.grantEpoch);}
 function proposals(scopeFor){return db.prepare('SELECT id,conversation AS conversationId,epoch AS grantEpoch,event AS evidenceId,revision,job,observation,basis,discarded FROM memory_proposals ORDER BY rowid DESC LIMIT 100').all().filter(x=>scopeFor(x.conversationId)?.grantEpoch===x.grantEpoch);}
 function proposal(scope,id){return db.prepare('SELECT id,event AS evidenceId,revision,job,observation,basis,discarded FROM memory_proposals WHERE id=? AND conversation=? AND epoch=?').get(id,scope.conversationId,scope.grantEpoch);}
 db.exec("CREATE UNIQUE INDEX IF NOT EXISTS adopted_proposal ON memory_revisions(proposal) WHERE proposal IS NOT NULL; PRAGMA user_version=2");
 return {accept,pattern,confirmed,review,catalogue,share,received,source,revisions,rememberProposal,automaticProposals,adopted,discard,availableForAnalysis,proposals,proposal,boundary:(scope,scopeFor)=>createHash('sha256').update(JSON.stringify([confirmed(scope),received(scope,scopeFor)])).digest('hex'),recent:({conversationId,grantEpoch})=>list.all(conversationId,grantEpoch).map(r=>({...r})),close:()=>db.close()};
}
