import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
// Private to this package. Nothing in this buffer schedules inference or runs an external action.
export function openRoomFacts(dir){
 mkdirSync(dir,{recursive:true,mode:0o700});const db=new DatabaseSync(join(dir,'room-activity.sqlite'));
 db.exec('CREATE TABLE IF NOT EXISTS terminal_facts (conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,task TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(conversation,epoch,event)) STRICT');
 const put=db.prepare('INSERT OR IGNORE INTO terminal_facts VALUES(?,?,?,?,?)');
 const list=db.prepare('SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? ORDER BY rowid DESC LIMIT 8');
 function accept(frame){
  const {conversationId:cid,grantEpoch:epoch}=frame;
  if(!cid||!epoch||frame.organizationId||frame.type==='reset')throw Error('本会话任务事实需要恢复；不推进游标');
  if(frame.type==='snapshot')return;
  if(frame.type!=='changed'||!Array.isArray(frame.records)||frame.records.some(r=>!r||r.conversationId!==cid||r.organizationId||!r.id||!r.taskId))throw Error('非当前会话的任务事实');
  db.exec('BEGIN');try{
   for(const r of frame.records){
   if(r.kind!=='run.finished'||!['completed','failed','cancelled'].includes(r.taskStatus)||!put.run(cid,epoch,r.id,r.taskId,r.taskStatus).changes)continue;
   // A single suggestion per consecutive-failure episode, never a dispatched job.
   const evidence=pattern({conversationId:cid,grantEpoch:epoch});
   if(evidence.length>=2&&!paused(cid,epoch)&&!db.prepare("SELECT 1 FROM investigations WHERE room=? AND epoch=? AND phase='open'").get(cid,epoch)){
    db.prepare('INSERT OR IGNORE INTO investigations(room,epoch,anchor,evidence,phase) VALUES(?,?,?,?,?)').run(cid,epoch,evidence[0],JSON.stringify(evidence),'open');
   }
   for(const plan of db.prepare("SELECT anchor,evidence FROM investigations JOIN local_checks USING(room,epoch,anchor) WHERE room=? AND epoch=? AND phase='open' AND approved=1").all(cid,epoch)){
    const key=[cid,epoch,plan.anchor];
    if(r.taskStatus!=='completed'){db.prepare('DELETE FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').run(...key);continue;}
    if(JSON.parse(plan.evidence).some(e=>db.prepare('SELECT task FROM terminal_facts WHERE conversation=? AND epoch=? AND event=?').get(cid,epoch,e)?.task===r.taskId))continue;
    db.prepare('INSERT OR IGNORE INTO followup_samples VALUES(?,?,?,?,?)').run(...key,r.taskId,r.id);
    if(db.prepare('SELECT count(*) n FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').get(...key).n===2)
      db.prepare("UPDATE investigations SET phase='awaiting-review',followup=? WHERE room=? AND epoch=? AND anchor=? AND phase='open'").run(r.id,...key);
   }
   if(r.taskStatus==='completed')db.prepare(`UPDATE investigations SET phase='observation-only',followup=? WHERE room=? AND epoch=? AND phase='open'
    AND NOT EXISTS (SELECT 1 FROM local_checks x WHERE x.room=investigations.room AND x.epoch=investigations.epoch AND x.anchor=investigations.anchor AND x.approved=1)
    AND NOT EXISTS (SELECT 1 FROM terminal_facts f,json_each(investigations.evidence) j WHERE f.conversation=room AND f.epoch=investigations.epoch AND f.event=j.value AND f.task=?)`).run(r.id,cid,epoch,r.taskId);
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 // Never infer a root cause or durable preference from status alone. Use only
 // the newest outcome of each distinct task, within this conversation and grant.
 function pattern({conversationId,grantEpoch}){
  const events=list.all(conversationId,grantEpoch),seen=new Set(),failed=[];
  for(const e of events){if(seen.has(e.taskId))continue;seen.add(e.taskId);
   if(e.status!=='failed')break;failed.push(e.evidenceId);if(failed.length===3)break;}
  return !paused(conversationId,grantEpoch)&&failed.length>=2?failed:[];
 }
 db.exec("CREATE TABLE IF NOT EXISTS investigations(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,evidence TEXT NOT NULL,phase TEXT NOT NULL,followup TEXT,outcome TEXT,PRIMARY KEY(room,epoch,anchor)) STRICT");
 db.exec('CREATE TABLE IF NOT EXISTS investigation_triage(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,PRIMARY KEY(room,epoch,anchor)) STRICT');
 db.exec('CREATE TABLE IF NOT EXISTS paused_suggestions(room TEXT NOT NULL,epoch TEXT NOT NULL,PRIMARY KEY(room,epoch)) STRICT');
 const paused=(cid,epoch)=>!!db.prepare('SELECT 1 FROM paused_suggestions WHERE room=? AND epoch=?').get(cid,epoch);
 function settings(scopeFor){return db.prepare('SELECT DISTINCT conversation,epoch FROM terminal_facts').all().flatMap(r=>{
  const scope=scopeFor(r.conversation);return scope?.grantEpoch===r.epoch?[{conversationId:r.conversation,grantEpoch:r.epoch,paused:paused(r.conversation,r.epoch)}]:[];
 });}
 function configure(scope,input){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||typeof input.paused!=='boolean')throw Error('当前会话设置不可用');
  const ids=[scope.conversationId,scope.grantEpoch];
  if(input.paused)db.prepare('INSERT OR IGNORE INTO paused_suggestions VALUES(?,?)').run(...ids);else db.prepare('DELETE FROM paused_suggestions WHERE room=? AND epoch=?').run(...ids);
  return {paused:input.paused};
 }
 function acknowledge(scope,input){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||typeof input.evidenceId!=='string')throw Error('当前会话未授权');
  const keys=[scope.conversationId,scope.grantEpoch,input.evidenceId];
  if(!db.prepare('SELECT 1 FROM investigations WHERE room=? AND epoch=? AND anchor=?').get(...keys))throw Error('建议不属于当前会话');
  db.prepare('INSERT OR IGNORE INTO investigation_triage VALUES(?,?,?)').run(...keys);
  return {acknowledged:true};
 }
 // The only local improvement supported here is a stricter, case-local review threshold.
 // No task text, model, credentials, external commands, or shared configuration.
 db.exec('CREATE TABLE IF NOT EXISTS local_checks(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(room,epoch,anchor)) STRICT');
 db.exec('CREATE TABLE IF NOT EXISTS followup_samples(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,task TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(room,epoch,anchor,task)) STRICT');
 function localCheck(scope,input,apply=false){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||typeof input.evidenceId!=='string'||paused(scope.conversationId,scope.grantEpoch))throw Error('当前会话未批准本地核对');
  const key=[scope.conversationId,scope.grantEpoch,input.evidenceId];
  db.exec('BEGIN IMMEDIATE');try{
   const row=db.prepare("SELECT evidence FROM investigations WHERE room=? AND epoch=? AND anchor=? AND (phase IN('open','observation-only') OR (phase='awaiting-review' AND NOT EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1)))").get(...key);
   if(!row)throw Error('调查已结束或不可见');
   if(apply){
    if(!db.prepare('SELECT 1 FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(...key))throw Error('请先验证方案');
    db.prepare('UPDATE local_checks SET approved=1 WHERE room=? AND epoch=? AND anchor=?').run(...key);
    db.prepare("UPDATE investigations SET phase='open',followup=NULL WHERE room=? AND epoch=? AND anchor=?").run(...key);
   }else if(!db.prepare('SELECT 1 FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(...key)){
    const ids=JSON.parse(row.evidence);
    if(!Array.isArray(ids)||ids.length<2||ids.length>3||new Set(ids).size!==ids.length)throw Error('失败证据不足');
    const tasks=new Set(ids.map(e=>db.prepare("SELECT task FROM terminal_facts WHERE conversation=? AND epoch=? AND event=? AND status='failed'").get(key[0],key[1],e)?.task));
    if(tasks.has(undefined)||tasks.size!==ids.length)throw Error('没有足够独立失败任务');
    db.prepare('INSERT INTO local_checks(room,epoch,anchor) VALUES(?,?,?)').run(...key);
   }
   db.exec('COMMIT');return {saved:true};
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 function checkReport(r){
  const key=[r.room,r.epoch,r.anchor],check=db.prepare('SELECT approved FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(...key);
  return check?{rule:'two-distinct-followups',approved:!!check.approved,independentFailures:JSON.parse(r.evidence).length,followups:db.prepare('SELECT event FROM followup_samples WHERE room=? AND epoch=? AND anchor=? ORDER BY rowid').all(...key).map(x=>x.event)}:null;
 }
 const visiblePhase=`CASE WHEN phase='awaiting-review' AND NOT EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1) THEN 'observation-only' ELSE phase END`;
 function reviews(scopeFor){return db.prepare(`SELECT *,${visiblePhase} AS visible_status FROM investigations ORDER BY rowid DESC`).all().filter(r=>scopeFor(r.room)?.grantEpoch===r.epoch).map(r=>({conversationId:r.room,grantEpoch:r.epoch,evidenceId:r.anchor,localCheck:checkReport(r),label:suggestion({conversationId:r.room,grantEpoch:r.epoch},r.anchor).label,evidence:JSON.parse(r.evidence),acknowledged:!!db.prepare('SELECT 1 FROM investigation_triage WHERE room=? AND epoch=? AND anchor=?').get(r.room,r.epoch,r.anchor),status:r.visible_status,followup:r.followup,outcome:r.outcome}));}
 function suggestion(scope,anchor){
  if(!scope||typeof anchor!=='string')throw Error('不可用的调查建议');
  const row=db.prepare(`SELECT evidence,${visiblePhase} AS phase FROM investigations WHERE room=? AND epoch=? AND anchor=?`).get(scope.conversationId,scope.grantEpoch,anchor);
  if(!row)throw Error('不可用的调查建议');
  const evidence=JSON.parse(row.evidence);return {id:anchor,label:'核对 '+evidence.length+' 个失败任务的共同原因',status:row.phase,evidenceIds:evidence};
 }
 function verify(scope,input){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||!['improved','not-improved','inconclusive'].includes(input.outcome)||typeof input.followup!=='string')throw Error('复核无效');
  const confirmedPlan=`EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1)
    AND 2=(SELECT count(*) FROM followup_samples s WHERE s.room=investigations.room AND s.epoch=investigations.epoch AND s.anchor=investigations.anchor)
    AND EXISTS(SELECT 1 FROM followup_samples s WHERE s.room=investigations.room AND s.epoch=investigations.epoch AND s.anchor=investigations.anchor AND s.event=investigations.followup)`;
  const updated=db.prepare(`UPDATE investigations SET phase='reviewed',outcome=? WHERE room=? AND epoch=? AND anchor=? AND followup=?
    AND ((phase='awaiting-review' AND ${confirmedPlan}) OR (?='inconclusive' AND (${visiblePhase})='observation-only'))`).run(input.outcome,scope.conversationId,scope.grantEpoch,input.evidenceId,input.followup,input.outcome);
  if(!updated.changes)throw Error('需要同一授权会话中实际的后续证据；不允许重复认定');
 }
 function issues(scope,cursor){
  if(!Number.isSafeInteger(cursor)||cursor<0)throw Error('无效分页位置');
  const rows=db.prepare(`SELECT anchor AS evidenceId,evidence,${visiblePhase} AS status,followup,outcome FROM investigations WHERE room=? AND epoch=? ORDER BY rowid LIMIT 21 OFFSET ?`).all(scope.conversationId,scope.grantEpoch,cursor);
  return {issues:rows.slice(0,20).map(r=>({...r,evidence:JSON.parse(r.evidence)})),nextCursor:rows.length>20?cursor+20:null};
 }
 return {accept,pattern,localCheck,suggestion,openSuggestions:scope=>db.prepare("SELECT anchor FROM investigations WHERE room=? AND epoch=? AND phase IN('open','observation-only','awaiting-review') ORDER BY rowid DESC LIMIT 16").all(scope.conversationId,scope.grantEpoch).map(r=>suggestion(scope,r.anchor)),settings,contextRevision:scope=>paused(scope.conversationId,scope.grantEpoch)?'suggestions-paused':'suggestions-enabled',configure,reviews,acknowledge,verify,issues,recent:({conversationId,grantEpoch})=>list.all(conversationId,grantEpoch).map(r=>({...r})),close:()=>db.close()};
}
