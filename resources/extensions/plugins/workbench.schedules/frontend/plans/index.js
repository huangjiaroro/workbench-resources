const root=document.getElementById('plans'),notice=document.getElementById('notice'),next=document.getElementById('next'),refresh=document.getElementById('refresh');
let cursor=null;
const description=r=>r.kind==='interval'?`每 ${r.hours} 小时，第 ${r.minute} 分`:r.kind==='weekly'?`每周 ${r.days.map(d=>'日一二三四五六'[d]).join('、')} ${r.time}`:`每天 ${r.time}`;
async function load(after=''){
 refresh.disabled=next.disabled=true;notice.textContent='';
 try{const result=await workbench.call('list',{cursor:after});root.replaceChildren();cursor=result.nextCursor;
  for(const p of result.plans){const section=document.createElement('section'),title=document.createElement('h3'),body=document.createElement('p'),details=document.createElement('p');title.textContent=p.employeeName+' · '+description(p.rule);body.textContent=p.prompt;body.style.whiteSpace='pre-wrap';details.textContent='会话 '+p.conversationId+' · '+p.timezone+' · 下次 '+new Date(p.next).toLocaleString()+(p.last?' · 上次任务 '+p.last:'')+(p.error?' · 最近受理错误 '+p.error:'');section.append(title,body,details);root.append(section);}
  notice.textContent=result.plans.length?'':cursor?'当前页没有有效计划，可查看下一页。':'暂无有效计划。';
 }catch(e){cursor=null;notice.textContent=String(e.message??e);}finally{refresh.disabled=false;next.disabled=!cursor;}
}
refresh.onclick=()=>load();next.onclick=()=>load(cursor??'');void load();
