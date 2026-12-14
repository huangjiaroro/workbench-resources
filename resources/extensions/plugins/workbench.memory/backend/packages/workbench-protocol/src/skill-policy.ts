import {WorkbenchError} from './index.ts';

export function skillRetirement(id:string){
  if(id==='workbench-organization-packager')return {replacementId:'workbench-hub',message:'组织归档技能已退役，请使用 workbench-hub 发布员工和组织模板。历史包与分配记录保留，不再用于当前任务。'};
  if(id==='git-worktree-flow')return {replacementId:'github--github-workflow',message:'Git 工作区协作技能已退役，请在组织中安装并启用 GitHub 插件，使用配套的 Git 与 GitHub 工作流。历史包与分配记录保留，不再用于当前任务。'};
}

export function assertActiveSkill(id:string):void {
  const retirement=skillRetirement(id);
  if(retirement)throw new WorkbenchError('skill_retired',retirement.message,409);
}
