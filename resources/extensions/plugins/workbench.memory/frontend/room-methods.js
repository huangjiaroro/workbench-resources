const root=document.getElementById('rows'),notice=document.getElementById('notice');
async function reload(){try{
 const rows=await workbench.call('list',{});root.replaceChildren();
 notice.textContent=rows.length?'':'还没有可用的任务证据。';
 for(const r of rows){const section=document.createElement('section'),name=document.createElement('p'),text=document.createElement('textarea');
  name.textContent='会话 '+r.conversationId+' · 任务 '+r.taskId+' · '+r.status;text.value=r.lesson;text.maxLength=500;text.setAttribute('aria-label','已验证的经验');const kind=document.createElement('select');kind.setAttribute('aria-label','记忆类型');kind.add(new Option('会话经验','method'));kind.add(new Option('此会话的明确偏好','preference'));kind.value=r.kind??'method';section.append(name,kind,text);
  for(const revoke of [false,true]){if(revoke&&!r.lesson)continue;const b=document.createElement('button');b.textContent=revoke?'撤回':'保存经验';b.onclick=async()=>{const lesson=revoke?'':text.value.trim();if(!revoke&&!lesson)return;try{await workbench.call('review',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,evidenceId:r.evidenceId,revision:r.revision,lesson,kind:kind.value});await reload();}catch(e){notice.textContent=String(e.message??e);}};section.append(b);}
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
}catch(e){notice.textContent=String(e.message??e);}}
document.getElementById('reload').onclick=reload;void reload();
