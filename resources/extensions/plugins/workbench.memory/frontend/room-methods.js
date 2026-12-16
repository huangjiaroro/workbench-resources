const root=document.getElementById('rows'),notice=document.getElementById('notice');
async function reload(){try{
 const rows=await workbench.call('list',{});root.replaceChildren();
 notice.textContent=rows.length?'':'还没有可用的任务证据。';
 for(const r of rows){const section=document.createElement('section'),name=document.createElement('p'),text=document.createElement('textarea');
  name.textContent='会话 '+r.conversationId+' · 任务 '+r.taskId+' · '+r.status;text.value=r.lesson;text.maxLength=500;text.setAttribute('aria-label','已验证的经验');const kind=document.createElement('select');kind.setAttribute('aria-label','记忆类型');kind.add(new Option('会话经验','method'));kind.add(new Option('此会话的明确偏好','preference'));kind.value=r.kind??'method';const conditions=document.createElement('textarea');conditions.value=r.conditions??'';conditions.maxLength=500;conditions.setAttribute('aria-label','适用条件');conditions.placeholder='适用条件（避免误用于其他任务）';section.append(name,kind,text,conditions);
  const payload=()=>({conversationId:r.conversationId,grantEpoch:r.grantEpoch,evidenceId:r.evidenceId,revision:r.revision});
  const propose=document.createElement('button');propose.textContent='根据我的观察生成候选';propose.onclick=async()=>{try{const observation=text.value.trim()+(conditions.value.trim()?'\n适用条件：'+conditions.value.trim():'');if(!observation.trim())throw Error('请填写已核实的观察');await workbench.call('propose',{...payload(),observation});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(propose);
  const history=document.createElement('button');history.textContent='查看修订';history.onclick=async()=>{try{const rows=await workbench.call('history',payload());const display=document.createElement('pre');display.textContent=rows.map(x=>`r${x.revision} ${x.kind}：${x.lesson||'已撤回'}\n适用条件：${x.conditions}`).join('\n\n')||'暂无修订';section.append(display);}catch(e){notice.textContent=String(e.message??e);}};section.append(history);
  for(const revoke of [false,true]){if(revoke&&!r.lesson)continue;const b=document.createElement('button');b.textContent=revoke?'撤回':'保存经验';b.onclick=async()=>{const lesson=revoke?'':text.value.trim();if(!revoke&&!lesson)return;try{await workbench.call('review',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,evidenceId:r.evidenceId,revision:r.revision,lesson,conditions:revoke?'':conditions.value.trim(),kind:kind.value});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(b);}
  if(r.lesson&&r.kind!=='preference'){
   const dest=document.createElement('select'),method=document.createElement('select');
   for(const row of new Map(rows.filter(x=>x.conversationId!==r.conversationId).map(x=>[x.conversationId,x])).values())dest.add(new Option(row.conversationId,row.conversationId));
   for(const [id,title] of [['verify-input','开始前核对输入材料的版本。'],['check-result','完成后用可观察的结果核对验收条件。']])method.add(new Option(title,id));
   if(dest.options.length){section.append(document.createTextNode('其他会话只接收下面选定的公开方法，不会收到你的经验原文。'),dest,method);
    for(const revoke of [false,true]){const b=document.createElement('button');b.textContent=revoke?'撤回该会话的采用':'确认让所选会话采用';b.onclick=async()=>{try{await workbench.call('share',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,evidenceId:r.evidenceId,revision:r.revision,destination:dest.value,destinationEpoch:rows.find(x=>x.conversationId===dest.value).grantEpoch,method:revoke?null:method.value});notice.textContent=revoke?'已撤回':'已采用公开方法';}catch(e){notice.textContent=String(e.message??e);}};section.append(b);}
   }
  }
  root.append(section);
 }
 const proposals=document.getElementById('proposals');proposals.replaceChildren();for(const r of await workbench.call('proposals',{})){
  const section=document.createElement('section'),text=document.createElement('p');text.textContent=`会话 ${r.conversationId} · ${r.discarded?'已放弃':r.adopted?'已采用':r.state}${r.stale?' · 已有新修订，不可采用':''}\n${r.candidate?`经验：${r.candidate.lesson}；适用条件：${r.candidate.conditions}`:r.error??(r.state==='completed'?'没有值得保留的经验':'等待执行')}`;section.append(text);
  if(['queued','running'].includes(r.state)||r.state==='completed'&&!r.stale&&r.candidate){const button=document.createElement('button'),adopt=r.state==='completed';button.textContent=adopt?'确认采用候选':'取消候选';button.onclick=async()=>{try{await workbench.call(adopt?'adopt':'cancel',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,id:r.id});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(button);}
  if(r.state==='completed'&&!r.stale&&r.candidate){
   const targets=rows.filter(x=>x.conversationId===r.conversationId&&x.grantEpoch===r.grantEpoch&&x.lesson&&x.kind==='method');
   if(targets.length){const select=document.createElement('select'),lesson=document.createElement('textarea'),conditions=document.createElement('textarea'),merge=document.createElement('button');for(const n of targets)select.add(new Option(n.lesson,n.evidenceId));lesson.placeholder='合并后的完整经验（人工确认）';lesson.maxLength=500;conditions.placeholder='合并后的适用条件';conditions.maxLength=500;merge.textContent='合并并修订选中经验';merge.onclick=async()=>{try{const target=targets.find(x=>x.evidenceId===select.value);await workbench.call('adopt',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,id:r.id,merge:{evidenceId:target.evidenceId,revision:target.revision,lesson:lesson.value,conditions:conditions.value}});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(select,lesson,conditions,merge);}
  }
  if(!r.discarded&&!r.adopted&&!['queued','running','unavailable'].includes(r.state)){const discard=document.createElement('button');discard.textContent='放弃候选';discard.onclick=async()=>{try{await workbench.call('discard',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,id:r.id});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(discard);}
  proposals.append(section);
 }
}catch(e){notice.textContent=String(e.message??e);}}
document.getElementById('reload').onclick=reload;void reload();
