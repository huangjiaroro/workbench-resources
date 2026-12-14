import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {preset,roles} from './professional-roles.mjs';
const ready=t=>preset.every(([role])=>t.members.some(m=>m.role===role));
const view=t=>({...t,rosterReady:ready(t),rosterSize:preset.length});
const jobs=new Map();
export function professionalStudio(){
 const write=(c,fn)=>{if(c.role!=='owner'||c.caller!=='short-drama-team')throw Error('需要本机所有者入口');const file=join(c.dataDir,'teams.v1.json'),prior=jobs.get(file)??Promise.resolve();
 const result=prior.catch(()=>{}).then(async()=>{const db=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{teams:[]};const save=()=>{const tmp=file+'.'+randomUUID();writeFileSync(tmp,JSON.stringify(db),{flag:'wx',mode:0o600});renameSync(tmp,file);};return fn(db,save);});jobs.set(file,result);return result.finally(()=>{if(jobs.get(file)===result)jobs.delete(file);});};
 function fields(i,ks){if(!i||Array.isArray(i)||typeof i!=='object'||Object.keys(i).some(k=>!ks.includes(k)))throw Error('参数不正确');}
 function title(v){if(typeof v!=='string'||!v.trim()||v.trim().length>100)throw Error('名称限 1–100 字');return v.trim();}
 function key(v){if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(v))throw Error('请求编号无效');return v;}
 return {list(i,c){fields(i,[]);return write(c,db=>({teams:db.teams.map(view)}));},
 settings(i,c){fields(i,['teamId','revision','name']);return write(c,(db,save)=>{const t=db.teams.find(x=>x.id===i.teamId);if(!t||i.revision!==(t.settingsRevision??0))throw Error('团队设置已改变，请刷新');const name=title(i.name);t.creationName??=t.title;t.title=name;t.settingsRevision=(t.settingsRevision??0)+1;save();return view(t);});},
 guide(i,c){fields(i,['teamId']);return write(c,db=>{const t=db.teams.find(x=>x.id===i.teamId);if(!t)throw Error('团队不存在');const guideFile=path=>readFileSync(new URL('../skills/drama-team-handbook/'+path,import.meta.url),'utf8');return {members:t.members.map(m=>({...m,description:roles.get(m.role).description,skills:roles.get(m.role).skills})),methods:guideFile('team.md'),artifacts:guideFile('artifacts.yaml')};});},
 team(i,c){fields(i,['title','requestKey']);const name=title(i.title),k=key(i.requestKey);return write(c,async(db,save)=>{let t=db.teams.find(x=>x.requestKey===k);if(t&&(t.creationName??t.title)!==name)throw Error('请求编号已用于其他团队');if(!t){t={id:randomUUID(),requestKey:k,title:name,members:[],works:[]};db.teams.push(t);save();}for(const [role,label] of preset){if(t.members.some(m=>m.role===role))continue;const {employeeId}=await c.call('host.collaboration.owner','employee',{requestKey:t.id+':'+role,displayName:label});t.members.push({employeeId,role,label});save();}return view(t);});},
 work(i,c){fields(i,['teamId','title','requestKey']);const name=title(i.title),k=key(i.requestKey);return write(c,async(db,save)=>{const t=db.teams.find(x=>x.id===i.teamId);if(!t||!ready(t))throw Error('请先完成团队组建');let w=t.works.find(x=>x.requestKey===k);if(w&&w.title!==name)throw Error('请求编号已用于其他作品');if(!w){w={id:randomUUID(),title:name,requestKey:k};t.works.push(w);save();}if(!w.workspaceId){const r=await c.call('host.collaboration.owner','workspace',{requestKey:w.id,title:name,employeeIds:t.members.map(m=>m.employeeId)});Object.assign(w,{workspaceId:r.workspaceId,conversationId:r.conversationId});save();}if(!w.productionReady){await c.callWorkspace(w.workspaceId,'short-drama-team.production','initialize',{roles:t.members.map(({employeeId,role})=>({employeeId,role}))});w.productionReady=true;save();}return w;});}};
}
