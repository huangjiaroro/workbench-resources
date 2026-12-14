let sequence=0;
async function drawRoster(){
 const current=++sequence,list=document.getElementById('roster'),status=document.getElementById('roster-status');
 list.replaceChildren();status.textContent='正在读取当前工程分工…';
 try{const {members}=await workbench.call('roster',{});if(current!==sequence)return;
  list.replaceChildren(...members.map(m=>{const li=document.createElement('li');li.textContent=m.label+' · '+m.employeeId;return li;}));status.textContent=members.length?'':'当前工程没有成员。';
 }catch{if(current===sequence)status.textContent='无法读取当前工程分工。';}
}
workbench.onData(value=>{
 drawRoster();
 const files=Array.isArray(value?.artifacts)?value.artifacts:[],list=document.getElementById('files');
 list.replaceChildren(...files.map(f=>{const n=document.createElement('li');n.textContent=f.relativePath||f.name||f.id;return n;}));
 document.getElementById('empty').textContent=files.length?'':'当前工作区没有可见产物。';
});

document.querySelector('[data-mount-conversation]').addEventListener('click',async()=>{
 const status=document.querySelector('[data-mount-status]');try{await workbench.mountView({extensionId:'workbench.conversation',viewId:'conversation'});status.textContent='';}
 catch{status.textContent='当前工作区没有可用的对话扩展。';}
});
