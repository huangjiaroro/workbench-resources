import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
// Private to this package. Nothing in this buffer schedules inference or runs an external action.
export function openRoomFacts(dir){
 mkdirSync(dir,{recursive:true,mode:0o700});const file=join(dir,'room-activity.sqlite');
 if(existsSync(file)){const old=new DatabaseSync(file,{readOnly:true});try{if(old.prepare('PRAGMA user_version').get().user_version!==6)throw Error('Unsupported private room database schema');}finally{old.close();}}
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS terminal_facts (conversation TEXT NOT NULL,epoch TEXT NOT NULL,event TEXT NOT NULL,task TEXT NOT NULL,status TEXT NOT NULL,seen_at INTEGER NOT NULL,priority INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(conversation,epoch,event)) STRICT');
 const put=db.prepare('INSERT OR IGNORE INTO terminal_facts(conversation,epoch,event,task,status,seen_at) VALUES(?,?,?,?,?,?)');
 const list=db.prepare('SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? ORDER BY rowid DESC LIMIT 8');
 function accept(frame,now=Date.now(),traceFor){
  const {conversationId:cid,grantEpoch:epoch}=frame;
  if(!cid||!epoch||frame.organizationId||frame.type==='reset')throw Error('本会话任务事实需要恢复；不推进游标');
  if(frame.type==='snapshot')return;
  if(frame.type!=='changed'||!Array.isArray(frame.records)||frame.records.some(r=>!r||r.conversationId!==cid||r.organizationId||!r.id||!r.taskId))throw Error('非当前会话的任务事实');
  db.exec('BEGIN');try{
   for(const r of frame.records){
   if(r.kind!=='run.finished'||!['completed','failed','cancelled'].includes(r.taskStatus)||!put.run(cid,epoch,r.id,r.taskId,r.taskStatus,now).changes)continue;
   // A single suggestion per consecutive-failure episode. Model work needs separate consent.
   const evidence=pattern({conversationId:cid,grantEpoch:epoch},traceFor);
   if(evidence.length>=2&&!paused(cid,epoch)&&!db.prepare("SELECT 1 FROM investigations WHERE room=? AND epoch=? AND phase='open'").get(cid,epoch)){
    db.prepare('INSERT OR IGNORE INTO investigations(room,epoch,anchor,evidence,phase) VALUES(?,?,?,?,?)').run(cid,epoch,evidence[0],JSON.stringify(evidence),'open');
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
 function pattern({conversationId,grantEpoch},traceFor){
  const events=list.all(conversationId,grantEpoch),seen=new Set(),failed=[];
  for(const e of events){const root=traceFor?.(e.evidenceId)?.rootTaskId??e.taskId;if(seen.has(root))continue;seen.add(root);
   if(e.status!=='failed')break;failed.push(e.evidenceId);if(failed.length===3)break;}
  return !paused(conversationId,grantEpoch)&&failed.length>=2?failed:[];
 }
 db.exec("CREATE TABLE IF NOT EXISTS investigations(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,evidence TEXT NOT NULL,phase TEXT NOT NULL,followup TEXT,outcome TEXT,review_note TEXT,artifact_verification TEXT,PRIMARY KEY(room,epoch,anchor)) STRICT");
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
 // A proposed method is scoped to the room and bound to the exact independently reviewed evidence.
 // No arbitrary file writes, external commands, or shared configuration.
 db.exec('CREATE TABLE IF NOT EXISTS local_checks(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0,instruction TEXT,conditions TEXT,basis TEXT,candidate TEXT,verification_job TEXT,PRIMARY KEY(room,epoch,anchor)) STRICT');
 db.exec('CREATE TABLE IF NOT EXISTS followup_samples(room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,task TEXT NOT NULL,event TEXT NOT NULL,trace_hash TEXT NOT NULL,resource_proof TEXT,PRIMARY KEY(room,epoch,anchor,task)) STRICT');
 function localCheck(scope,input,apply=false,candidate=null){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||typeof input.evidenceId!=='string'||paused(scope.conversationId,scope.grantEpoch))throw Error('当前会话未批准本地核对');
  const key=[scope.conversationId,scope.grantEpoch,input.evidenceId];
  db.exec('BEGIN IMMEDIATE');try{
   const row=db.prepare("SELECT evidence FROM investigations WHERE room=? AND epoch=? AND anchor=? AND (phase IN('open','observation-only') OR (phase='awaiting-review' AND NOT EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1)))").get(...key);
   if(!row)throw Error('调查已结束或不可见');
   if(apply){
    const basis=candidate?.basis;
    const check=db.prepare('SELECT candidate FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(...key);
    if(!check?.candidate||check.candidate!==JSON.stringify(candidate))throw Error('请先独立验证确切方案');
    if(!Array.isArray(basis)||basis.length<2||new Set(basis.map(x=>x.rootTaskId)).size!==basis.length||typeof input.instruction!=='string'||!input.instruction.trim()||input.instruction.length>500||typeof input.conditions!=='string'||!input.conditions.trim()||input.conditions.length>500)throw Error('请提供明确的改进方法、适用条件和独立证据授权');
    db.prepare('UPDATE local_checks SET approved=1,instruction=?,conditions=?,basis=? WHERE room=? AND epoch=? AND anchor=?').run(input.instruction.trim(),input.conditions.trim(),JSON.stringify(basis),...key);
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
 function prepared(scope,anchor){
  const row=db.prepare('SELECT candidate,verification_job AS job,approved FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(scope.conversationId,scope.grantEpoch,anchor);
  return row?.candidate?{candidate:JSON.parse(row.candidate),job:row.job,approved:!!row.approved}:null;
 }
 function prepareCheck(scope,anchor,candidate,job){
  if(paused(scope.conversationId,scope.grantEpoch)||!db.prepare("SELECT 1 FROM investigations WHERE room=? AND epoch=? AND anchor=? AND phase IN('open','observation-only')").get(scope.conversationId,scope.grantEpoch,anchor))throw Error('调查已结束或暂停');
  if(!db.prepare('UPDATE local_checks SET candidate=?,verification_job=? WHERE room=? AND epoch=? AND anchor=? AND approved=0').run(JSON.stringify(candidate),job,scope.conversationId,scope.grantEpoch,anchor).changes)throw Error('请先核对独立失败证据');
 }
 function checkReport(r){
  const key=[r.room,r.epoch,r.anchor],check=db.prepare('SELECT approved,instruction,conditions,candidate,verification_job FROM local_checks WHERE room=? AND epoch=? AND anchor=?').get(...key);
  return check?{rule:'two-distinct-delivered-root-followups',approved:!!check.approved,instruction:check.instruction,conditions:check.conditions,candidate:check.candidate?JSON.parse(check.candidate):null,verificationJob:check.verification_job,independentFailures:JSON.parse(r.evidence).length,followups:db.prepare('SELECT event FROM followup_samples WHERE room=? AND epoch=? AND anchor=? ORDER BY rowid').all(...key).map(x=>x.event)}:null;
 }
 const visiblePhase=`CASE WHEN phase='awaiting-review' AND NOT EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1) THEN 'observation-only' ELSE phase END`;
 function reviews(scopeFor){return db.prepare(`SELECT *,${visiblePhase} AS visible_status FROM investigations ORDER BY rowid DESC`).all().filter(r=>scopeFor(r.room)?.grantEpoch===r.epoch).map(r=>({conversationId:r.room,grantEpoch:r.epoch,evidenceId:r.anchor,localCheck:checkReport(r),label:suggestion({conversationId:r.room,grantEpoch:r.epoch},r.anchor).label,evidence:JSON.parse(r.evidence),acknowledged:!!db.prepare('SELECT 1 FROM investigation_triage WHERE room=? AND epoch=? AND anchor=?').get(r.room,r.epoch,r.anchor),status:r.visible_status,followup:r.followup,outcome:r.outcome,reviewNote:r.review_note,artifactVerification:r.artifact_verification?JSON.parse(r.artifact_verification):null}));}
 function suggestion(scope,anchor){
  if(!scope||typeof anchor!=='string')throw Error('不可用的调查建议');
  const row=db.prepare(`SELECT evidence,${visiblePhase} AS phase FROM investigations WHERE room=? AND epoch=? AND anchor=?`).get(scope.conversationId,scope.grantEpoch,anchor);
  if(!row)throw Error('不可用的调查建议');
  const evidence=JSON.parse(row.evidence);return {id:anchor,label:evidence.length===1?'核对单个待调查失败信号':'核对 '+evidence.length+' 个失败任务的共同原因',status:row.phase,evidenceIds:evidence};
 }
 function verify(scope,input,traceFor,artifactVerification=null){
  if(!scope||scope.conversationId!==input.conversationId||scope.grantEpoch!==input.grantEpoch||!['improved','not-improved','inconclusive'].includes(input.outcome)||typeof input.followup!=='string')throw Error('复核无效');
  const key=[scope.conversationId,scope.grantEpoch,input.evidenceId];
  if(input.outcome!=='inconclusive'){
   if(typeof input.reviewNote!=='string'||!input.reviewNote.trim()||input.reviewNote.length>2000)throw Error('请记录实际复核的验收依据，任务完成状态不能证明改善');
   const samples=db.prepare('SELECT event,trace_hash,resource_proof FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').all(...key);
   if(samples.length!==2||samples.some(x=>{const trace=traceFor(x.event);return !trace||hash(trace)!==x.trace_hash;}))throw Error('后续证据授权或内容已改变');
   if(input.outcome==='improved'&&artifactVerification?.after?.kind&&samples.some(x=>x.resource_proof!==hash(artifactVerification.after)))throw Error('后续任务没有绑定当前更新后的资源版本，请重新收集样本');
  }
  const confirmedPlan=`EXISTS(SELECT 1 FROM local_checks c WHERE c.room=investigations.room AND c.epoch=investigations.epoch AND c.anchor=investigations.anchor AND c.approved=1)
    AND 2=(SELECT count(*) FROM followup_samples s WHERE s.room=investigations.room AND s.epoch=investigations.epoch AND s.anchor=investigations.anchor)
    AND EXISTS(SELECT 1 FROM followup_samples s WHERE s.room=investigations.room AND s.epoch=investigations.epoch AND s.anchor=investigations.anchor AND s.event=investigations.followup)`;
  const updated=db.prepare(`UPDATE investigations SET phase='reviewed',outcome=?,review_note=?,artifact_verification=? WHERE room=? AND epoch=? AND anchor=? AND followup=?
    AND ((phase='awaiting-review' AND ${confirmedPlan}) OR (?='inconclusive' AND (${visiblePhase})='observation-only'))`).run(input.outcome,typeof input.reviewNote==='string'?input.reviewNote.trim().slice(0,2000):'',artifactVerification?JSON.stringify(artifactVerification):null,scope.conversationId,scope.grantEpoch,input.evidenceId,input.followup,input.outcome);
  if(!updated.changes)throw Error('需要同一授权会话中实际的后续证据；不允许重复认定');
 }
 function issues(scope,cursor){
  if(!Number.isSafeInteger(cursor)||cursor<0)throw Error('无效分页位置');
  const rows=db.prepare(`SELECT anchor AS evidenceId,evidence,${visiblePhase} AS status,followup,outcome FROM investigations WHERE room=? AND epoch=? ORDER BY rowid LIMIT 21 OFFSET ?`).all(scope.conversationId,scope.grantEpoch,cursor);
  return {issues:rows.slice(0,20).map(r=>({...r,evidence:JSON.parse(r.evidence)})),nextCursor:rows.length>20?cursor+20:null};
 }
 const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 const layerKey=anchor=>'approved-'+hash(anchor).slice(0,24);
 function plans(scope,traceFor){
  if(paused(scope.conversationId,scope.grantEpoch))return [];
  return db.prepare(`SELECT i.anchor,i.phase,i.outcome,c.instruction,c.conditions,c.basis,c.candidate FROM investigations i JOIN local_checks c USING(room,epoch,anchor) WHERE i.room=? AND i.epoch=? AND c.approved=1 AND (i.phase IN('open','awaiting-review') OR i.phase='reviewed' AND i.outcome='improved') ORDER BY i.rowid LIMIT 8`).all(scope.conversationId,scope.grantEpoch).flatMap(r=>{
   const basis=JSON.parse(r.basis);if(basis.some(b=>{const trace=traceFor(b.evidenceId);return !trace||hash(trace)!==b.hash;}))return [];
   return [{anchor:r.anchor,phase:r.phase,basis,resource:JSON.parse(r.candidate).resource??null,layer:{key:layerKey(r.anchor),items:[{instruction:r.instruction,conditions:r.conditions}]}}];
  });
 }
 function observeDelivered(scope,event,traceFor,resourceFor){
  const trace=traceFor(event);if(!trace)return;
  for(const plan of plans(scope,traceFor)){
   if((plan.phase!=='open'&&!(plan.phase==='awaiting-review'&&plan.resource))||plan.basis.some(b=>b.rootTaskId===trace.rootTaskId)||trace.deliveredLayers?.['workbench.evolution:'+plan.layer.key]!==hash(plan.layer.items))continue;
   const key=[scope.conversationId,scope.grantEpoch,plan.anchor];
   let proof=null;
   if(plan.resource){
    try{const actual=resourceFor(plan.resource);if(!Number.isFinite(Date.parse(trace.startedAt))||Date.parse(trace.startedAt)<=Date.parse(actual.installedAt))continue;proof=hash(actual);}catch{continue;}
   }
   db.exec('BEGIN IMMEDIATE');try{
    if(plan.resource&&db.prepare('SELECT 1 FROM followup_samples WHERE room=? AND epoch=? AND anchor=? AND resource_proof IS NOT ?').get(...key,proof)){
     db.prepare('DELETE FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').run(...key);
     db.prepare("UPDATE investigations SET phase='open',followup=NULL WHERE room=? AND epoch=? AND anchor=? AND phase='awaiting-review'").run(...key);
    }
    if(Number(db.prepare('SELECT count(*) n FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').get(...key).n)<2)db.prepare('INSERT OR IGNORE INTO followup_samples VALUES(?,?,?,?,?,?,?)').run(...key,trace.rootTaskId,event,hash(trace),proof);
    if(db.prepare('SELECT count(*) n FROM followup_samples WHERE room=? AND epoch=? AND anchor=?').get(...key).n===2)db.prepare("UPDATE investigations SET phase='awaiting-review',followup=? WHERE room=? AND epoch=? AND anchor=? AND phase='open'").run(event,...key);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
 }
 db.exec('CREATE TABLE IF NOT EXISTS model_investigations(id TEXT PRIMARY KEY,room TEXT NOT NULL,epoch TEXT NOT NULL,anchor TEXT NOT NULL,job TEXT NOT NULL,observation TEXT NOT NULL,basis TEXT) STRICT');
 function modelEvidence(scope,anchor){
  if(!scope||paused(scope.conversationId,scope.grantEpoch))throw Error('当前会话未批准调查');
  const row=suggestion(scope,anchor);if(!['open','observation-only','awaiting-review'].includes(row.status))throw Error('调查已结束');
  return row.evidenceIds.map(id=>{
   const fact=db.prepare('SELECT event AS evidenceId,task AS taskId,status FROM terminal_facts WHERE conversation=? AND epoch=? AND event=?').get(scope.conversationId,scope.grantEpoch,id);
   if(!fact||fact.status!=='failed')throw Error('调查证据已改变');return fact;
  });
 }
 // Stored arrival time survives restarts; explicit owner priority is not inferred
 // from model output. A bounded scan uses only independently authorized traces.
 function signals(scope){return db.prepare("SELECT event AS evidenceId,task AS taskId,status,seen_at AS seenAt,priority FROM terminal_facts WHERE conversation=? AND epoch=? AND status='failed' ORDER BY priority DESC,rowid DESC LIMIT 64").all(scope.conversationId,scope.grantEpoch);}
 function prioritize(scope,id){if(!db.prepare("UPDATE terminal_facts SET priority=1 WHERE conversation=? AND epoch=? AND event=? AND status='failed'").run(scope.conversationId,scope.grantEpoch,id).changes)throw Error('当前失败证据不可用');}
 function automaticCase(scope,basis){
  const key=[scope.conversationId,scope.grantEpoch],ids=basis.map(b=>b.evidenceId),encoded=JSON.stringify(ids);
  const exact=db.prepare("SELECT anchor,evidence FROM investigations WHERE room=? AND epoch=? AND phase IN('open','observation-only')").all(...key).find(r=>{const old=JSON.parse(r.evidence);return old.length===ids.length&&old.every(id=>ids.includes(id));});
  if(exact)return exact.anchor;
  // A new case never rewrites a manually reviewed or adopted investigation.
  const anchor='auto-'+hash(basis).slice(0,32);
  db.prepare("INSERT OR IGNORE INTO investigations(room,epoch,anchor,evidence,phase) VALUES(?,?,?,?,'open')").run(...key,anchor,encoded);
  return anchor;
 }
 function manuallyHandled(scope){return db.prepare(`SELECT DISTINCT j.value AS evidenceId FROM investigations i,json_each(i.evidence) j WHERE i.room=? AND i.epoch=? AND (EXISTS(SELECT 1 FROM local_checks c WHERE c.room=i.room AND c.epoch=i.epoch AND c.anchor=i.anchor) OR EXISTS(SELECT 1 FROM investigation_triage t WHERE t.room=i.room AND t.epoch=i.epoch AND t.anchor=i.anchor) OR EXISTS(SELECT 1 FROM model_investigations m WHERE m.room=i.room AND m.epoch=i.epoch AND m.anchor=i.anchor AND m.basis IS NULL))`).all(scope.conversationId,scope.grantEpoch).map(r=>r.evidenceId);}
 function automaticModels(scope){return db.prepare('SELECT id,anchor,basis FROM model_investigations WHERE room=? AND epoch=? AND basis IS NOT NULL').all(scope.conversationId,scope.grantEpoch);}
 function rememberModel(scope,id,anchor,job,observation,basis=null){db.prepare('INSERT OR IGNORE INTO model_investigations VALUES(?,?,?,?,?,?,?)').run(id,scope.conversationId,scope.grantEpoch,anchor,job,observation,basis?JSON.stringify(basis):null);}
 function modelInvestigations(scopeFor){return db.prepare('SELECT id,room AS conversationId,epoch AS grantEpoch,anchor AS evidenceId,job,observation,basis FROM model_investigations ORDER BY rowid DESC LIMIT 100').all().filter(r=>scopeFor(r.conversationId)?.grantEpoch===r.grantEpoch);}
 db.exec("PRAGMA user_version=6");
 return {accept,pattern,plans,observeDelivered,modelEvidence,rememberModel,modelInvestigations,localCheck,prepared,prepareCheck,suggestion,openSuggestions:scope=>db.prepare("SELECT anchor FROM investigations WHERE room=? AND epoch=? AND phase IN('open','observation-only','awaiting-review') ORDER BY rowid DESC LIMIT 16").all(scope.conversationId,scope.grantEpoch).map(r=>suggestion(scope,r.anchor)),signals,prioritize,automaticCase,automaticModels,manuallyHandled,settings,contextRevision:scope=>paused(scope.conversationId,scope.grantEpoch)?'suggestions-paused':'suggestions-enabled',configure,reviews,acknowledge,verify,issues,recent:({conversationId,grantEpoch})=>list.all(conversationId,grantEpoch).map(r=>({...r})),close:()=>db.close()};
}
