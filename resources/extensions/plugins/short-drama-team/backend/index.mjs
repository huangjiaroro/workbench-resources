import {professionalStudio} from './studio.mjs';
import {existsSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {roles,preset} from './professional-roles.mjs';
const keys=(input,allowed)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))throw Error('不接受额外的身份、工作区或表单字段');};
const filename=c=>{if(!c.workspaceId)throw Error('需要已绑定的作品工作区');return join(c.dataDir,'production.json');};
const read=c=>{const file=filename(c);return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{revision:0,brief:'',roles:[]};};
const owner=c=>{if(c.role!=='owner'||!c.workspaceId)throw Error('需要作品所有者视图');};
const workspacePage=c=>{if(!(c.role==='owner'||c.role==='remote'&&c.actor?.kind==='device')||!c.workspaceId||!Array.isArray(c.employeeIds))throw Error('需要当前作品页面身份');};
function update(c,input,change){workspacePage(c);const s=read(c);if(!Number.isSafeInteger(input.revision)||s.revision!==input.revision)throw Error('作品已变更，请刷新后再保存');change(s);s.revision++;const file=filename(c),tmp=file+'.'+randomUUID();try{writeFileSync(tmp,JSON.stringify(s),{flag:'wx',mode:0o600});renameSync(tmp,file);}finally{rmSync(tmp,{force:true});}return s;}
const stages=['策划','编剧','导演规划','制作','后期','交付'];
const boardView=s=>({...s,stages,progress:s.progress??null,roleOptions:preset,roleDetails:Object.fromEntries([...roles].map(([id,r])=>[id,{description:r.description,skills:r.skills}]))});
export function activate(ctx){ctx.provide('short-drama-team.studio',professionalStudio());ctx.provide('short-drama-team.task-context.v1',{async recommend(input,c){keys(input,[]);const result=await c.call('short-drama-team.production','recommend',{});return result;},resolve(input,c){keys(input,[]);return c.call('short-drama-team.production','context',{});}});ctx.provide('short-drama-team.production',{
 initialize(input,c){owner(c);keys(input,['roles']);if(!Array.isArray(c.employeeIds)||!Array.isArray(input.roles)||input.roles.length!==c.employeeIds.length||new Set(input.roles.map(r=>r.employeeId)).size!==c.employeeIds.length||input.roles.some(r=>!c.employeeIds.includes(r.employeeId)||!roles.has(r.role)))throw Error('岗位必须对应当前作品协作员工');const s=read(c);if(s.revision>0)return {initialized:true};update(c,{revision:0},x=>{x.roles=input.roles.map(({employeeId,role})=>({employeeId,role}));});return {initialized:true};},
 handbook(input,c){keys(input,[]);workspacePage(c);if(!existsSync(filename(c)))throw Error('当前作品尚未初始化');
  const asset=path=>{const data=readFileSync(new URL('../skills/drama-team-handbook/'+path,import.meta.url));if(data.length>49152)throw Error('手册超出显示限制');return data.toString('utf8');};
  return {methods:asset('team.md'),artifacts:asset('artifacts.yaml')};
 },
 board(input,c){keys(input,[]);workspacePage(c);return boardView(read(c));},
 progress(input,c){keys(input,['revision','stage','note']);if(!stages.includes(input.stage)||typeof input.note!=='string'||input.note.length>600)throw Error('请选择有效阶段，进度说明限 600 字');return boardView(update(c,input,s=>{s.progress={stage:input.stage,note:input.note.trim()};}));},
 brief(input,c){keys(input,['revision','brief']);if(typeof input.brief!=='string'||input.brief.length>4000)throw Error('简报限 4000 字');return boardView(update(c,input,s=>{s.brief=input.brief;}));},
 assign(input,c){keys(input,['revision','employeeId','role']);if((Array.isArray(c.employeeIds)&&!c.employeeIds.includes(input.employeeId))||typeof input.employeeId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(input.employeeId)||!(roles.has(input.role)||input.role===null))throw Error('员工或岗位不正确');return boardView(update(c,input,s=>{s.roles=s.roles.filter(r=>r.employeeId!==input.employeeId);if(input.role)s.roles.push({employeeId:input.employeeId,role:input.role});if(s.roles.length>256)throw Error('岗位数达到上限');}));},
 recommend(input,c){keys(input,[]);if(c.role!=='employee'||!c.employeeId||!c.taskId)throw Error('需要当前任务员工身份');const assigned=read(c).roles.find(r=>r.employeeId===c.employeeId)?.role;return {recommendedSkills:roles.get(assigned)?.skills??[]};},
 context(input,c){keys(input,[]);if(c.role!=='employee'||!c.employeeId||!c.taskId)throw Error('需要当前任务员工身份');const s=read(c),assigned=s.roles.find(r=>r.employeeId===c.employeeId)?.role;const r=roles.get(assigned);return {brief:s.brief,role:r?.label??null,recommendedSkills:r?.skills??[],...(r?{responsibility:r.description,roleProfile:{skillId:'drama-team-handbook',path:r.profile}}:{})};}
});}
