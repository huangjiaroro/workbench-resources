const el=id=>document.getElementById(id);let state=null,busy=false;
function showRole(){const sel=el('role'),v=state?.roles.find(x=>x.employeeId===el('employee').value)?.role??'';sel.replaceChildren();for(const [key,label] of [['','不分配'],...(state?.roleOptions??[])]){const o=document.createElement('option');o.value=key;o.textContent=label;sel.append(o);}sel.value=v;describeRole();}
function describeRole(){const details=state?.roleDetails?.[el('role').value];el('role-description').textContent=details?.description??'';el('role-skills').textContent=details?.skills?.length?'推荐技能（不限制其他能力）：'+details.skills.join('、'):'';}
el('role').onchange=describeRole;
workbench.onData(data=>{const select=el('employee'),prev=select.value;select.replaceChildren();for(const e of data?.employees??[]){const o=document.createElement('option');o.value=e.id;o.textContent=e.name;select.append(o);}if([...select.options].some(o=>o.value===prev))select.value=prev;showRole();});
async function act(method,input){if(busy)return;busy=true;try{state=await workbench.call(method,input);el('brief').value=state.brief;const stage=el('stage');stage.replaceChildren();for(const name of state.stages??[]){const o=document.createElement('option');o.textContent=name;o.value=name;stage.append(o);}stage.value=state.progress?.stage??'';el('progress-note').value=state.progress?.note??'';el('progress-state').textContent=state.progress?'当前阶段：'+state.progress.stage:'本作品尚未记录制作进度';showRole();el('status').textContent='已同步当前作品';}catch(e){el('status').textContent=String(e.message??e);}finally{busy=false;}}
el('employee').onchange=showRole;el('refresh').onclick=()=>act('board',{});el('save').onclick=()=>state&&act('brief',{brief:el('brief').value,revision:state.revision});el('assign').onclick=()=>state&&el('employee').value&&act('assign',{employeeId:el('employee').value,role:el('role').value||null,revision:state.revision});act('board',{});

document.querySelector('[data-mount-conversation]').addEventListener('click',async()=>{
 const status=document.querySelector('[data-mount-status]');try{await workbench.mountView({extensionId:'workbench.conversation',viewId:'conversation'});status.textContent='';}
 catch{status.textContent='当前工作区没有可用的对话扩展。';}
});

let handbookLoading=false,handbookReady=false;
el('handbook').addEventListener('toggle',async()=>{
 if(!el('handbook').open||handbookLoading||handbookReady)return;
 handbookLoading=true;el('handbook-status').textContent='正在读取手册…';
 try{const {methods,artifacts}=await workbench.call('handbook',{});el('team-methods').textContent=methods;el('artifact-conventions').textContent=artifacts;handbookReady=true;el('handbook-status').textContent='';}
 catch(e){el('handbook-status').textContent=String(e.message??e)+'；收起后可重新打开。';}
 finally{handbookLoading=false;}
});

el('save-progress').onclick=()=>state&&act('progress',{revision:state.revision,stage:el('stage').value,note:el('progress-note').value});
async function openSection(ref,label){const status=document.querySelector('[data-mount-status]');try{await workbench.mountView(ref);status.textContent=label?('已打开'+label):'';}catch{status.textContent=(label??'目标页面')+'在当前作品不可用，请检查是否安装并已允许展示。';}}
el('show-production').onclick=()=>openSection(null);
el('open-materials').onclick=()=>openSection({extensionId:'short-drama-team',viewId:'materials'},'作品资料');
el('open-pixel').onclick=()=>openSection({extensionId:'pixel-studio',viewId:'pixel-studio'},'像素工作室');
