import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const roles={leader:'技术负责人',researcher:'技术研究员',backend:'后端开发工程师',frontend:'前端开发工程师',qa:'测试工程师',release:'集成发布工程师'};
export function activate(ctx){
 ctx.provide('engineering-team.methods',{
  async initialize(input,c){if(c.role!=='owner'||c.caller!=='engineering-team'||!c.workspaceId||!Array.isArray(c.employeeIds)||!Array.isArray(input.members)||input.members.length!==c.employeeIds.length||new Set(input.members.map(m=>m.employeeId)).size!==c.employeeIds.length||input.members.some(m=>!c.employeeIds.includes(m.employeeId)||!Object.hasOwn(roles,m.role)))throw Error('岗位必须来自当前工程');
   const file=join(c.dataDir,'role-methods.json'),data=JSON.stringify(input.members.map(({role,employeeId})=>({role,employeeId})));
   try{await writeFile(file,data,{mode:0o600,flag:'wx'});}catch(e){if(e.code!=='EEXIST'||await readFile(file,'utf8')!==data)throw e;}return {initialized:true};},
  async roster(input,c){
   if(!(c.role==='owner'||c.role==='remote'&&c.actor?.kind==='device')||c.caller!=='engineering-team'||!c.workspaceId||!Array.isArray(c.employeeIds)||!input||Object.keys(input).length)throw Error('需要当前工程的只读视图');
   const assignments=new Map(JSON.parse(await readFile(join(c.dataDir,'role-methods.json'),'utf8')).map(m=>[m.employeeId,m.role]));
   return {members:c.employeeIds.map(employeeId=>({employeeId,label:roles[assignments.get(employeeId)]??'未分配岗位'}))};
  },
  async role(i,c){if(c.role!=='employee'||!c.taskId||!c.workspaceId||!c.employeeId||!i||Object.keys(i).length)throw Error('需要当前任务上下文');const members=JSON.parse(await readFile(join(c.dataDir,'role-methods.json'),'utf8'));const role=members.find(x=>x.employeeId===c.employeeId)?.role;return {role:role?roles[role]:null,handbook:'engineering-handbook',method:role?'role-'+role+'.md':'playbook.md',artifacts:'artifacts.yaml'};}
 });
 const pending=new Map();
 function run(c,fn){
  if(c.role!=='owner'||c.caller!=='engineering-team')throw Error('需要工程扩展所有者入口');
  const path=join(c.dataDir,'projects.json'), prior=pending.get(path)??Promise.resolve();
  const run=prior.catch(()=>{}).then(async()=>{
   let projects;try{projects=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;projects=[];}
   const save=async()=>{const tmp=path+'.'+randomUUID();await writeFile(tmp,JSON.stringify(projects),{flag:'wx',mode:0o600});await rename(tmp,path);};
   return fn(projects,save);
  });pending.set(path,run);return run.finally(()=>{if(pending.get(path)===run)pending.delete(path);});
 }
 ctx.provide('engineering-team.projects',{
  list(i,c){if(!i||Object.keys(i).length)throw Error('不接受额外参数');return run(c,projects=>({projects}));},
  create(i,c){if(!i||Object.keys(i).some(k=>!['title','requestKey'].includes(k))||typeof i.title!=='string'||!i.title.trim()||i.title.trim().length>100||typeof i.requestKey!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(i.requestKey))throw Error('工程名或请求编号无效');
   return run(c,async(projects,save)=>{const title=i.title.trim();let p=projects.find(p=>p.requestKey===i.requestKey);
    if(p&&p.title!==title)throw Error('不同工程不能复用请求编号');
    if(!p){p={id:randomUUID(),title,requestKey:i.requestKey,members:[]};projects.push(p);await save();}
    for(const [role,label] of Object.entries(roles)){if(p.members.some(m=>m.role===role))continue;const {employeeId}=await c.call('host.collaboration.owner','employee',{requestKey:p.id+':'+role,displayName:label});p.members.push({role,label,employeeId});await save();}
    if(!p.workspaceId){const {workspaceId,conversationId}=await c.call('host.collaboration.owner','workspace',{requestKey:p.id,title,employeeIds:p.members.map(m=>m.employeeId)});Object.assign(p,{workspaceId,conversationId});await save();}if(!p.ready){await c.callWorkspace(p.workspaceId,'engineering-team.methods','initialize',{members:p.members});p.ready=true;await save();}return p;
   });
  }
 });
}
