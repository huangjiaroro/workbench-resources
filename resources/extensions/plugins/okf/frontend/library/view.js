const ui=workbench.ui, call=(id,a)=>workbench.call(id,a);let busy=false,loaded=null,offset=0,last='list',next=null;
const v=id=>String(ui.value(id)||'').trim(),lib=()=>({library:v('library')});
function act(id,fn){ui.on(id,'click',async()=>{if(busy)return;busy=true;try{await fn();}catch(e){ui.text('status','操作未完成：'+e.message)}finally{busy=false}})}
function fmt(o){return JSON.stringify(o,null,2)}
act('libraries',async()=>{const r=await call('libraries',{});ui.text('library-list',r.items.map(x=>x.id+' · '+x.title).join('\n')||'还没有知识库');ui.text('status','知识库 '+r.total+' 个')});
act('create',async()=>{const r=await call('create',{...lib(),title:v('title'),description:v('description')});ui.text('status','已创建 '+r.id);loaded=null});
async function listing(id){last=id;const r=await call(id,{...lib(),query:v('query'),offset,limit:30});next=r.nextOffset;ui.text('hits',r.items.map(x=>x.id+' · '+x.title+' ['+x.trust+']').join('\n')||'无匹配');ui.text('status','共 '+r.total+' 条；当前 '+offset+' 起');ui.disabled('next',next===null);ui.disabled('prev',offset===0)}
for(const id of ['list','search'])act(id,async()=>{offset=0;await listing(id)});
act('next',async()=>{if(next!==null){offset=next;await listing(last)}});act('prev',async()=>{offset=Math.max(0,offset-30);await listing(last)});
act('read',async()=>{const r=await call('read',{...lib(),id:v('doc')});loaded={library:v('library'),id:v('doc'),sha:r.sha256};ui.value('raw',r.raw);ui.text('metadata',r.trust+' · '+r.sha256);ui.text('status','已读取原文')});
act('new',async()=>{loaded={library:v('library'),id:v('doc'),sha:'new'};ui.value('raw','---\ntype: concept\ntitle: 新知识\n---\n\n# 新知识\n');ui.text('metadata','新建文档；不会覆盖现有内容')});
act('put',async()=>{if(!loaded||loaded.library!==v('library')||loaded.id!==v('doc'))throw Error('先读取或新建当前文档');const r=await call('put',{...lib(),id:v('doc'),raw:String(ui.value('raw')||''),expected:loaded.sha});loaded.sha=r.sha256;ui.text('metadata',r.sha256);ui.text('status','已保存；重新读取以查看规范化元数据')});
for(const id of ['validate','graph','index','log'])act(id,async()=>{const r=await call(id,lib());ui.text('detail',fmt(r).slice(0,65000));ui.text('status','操作完成（结果按页展示）')});
