const rooms=document.getElementById('rooms'),notice=document.getElementById('notice');
async function load(){try{const rows=await workbench.call('list',{});rooms.replaceChildren();notice.textContent=rows.length?'':'暂无符合条件的会话。';
for(const r of rows){const row=document.createElement('p'),button=document.createElement('button');row.append(document.createTextNode(r.conversationId+' · '+(r.paused?'已暂停':'生成建议')+' '));
button.textContent=r.paused?'恢复':'暂停';button.onclick=async()=>{button.disabled=true;try{await workbench.call('configure',{conversationId:r.conversationId,grantEpoch:r.grantEpoch,paused:!r.paused});await load();}catch(e){notice.textContent=String(e.message??e);button.disabled=false;}};row.append(button);rooms.append(row);}
}catch(e){notice.textContent=String(e.message??e);}}document.getElementById('refresh').onclick=load;void load();
