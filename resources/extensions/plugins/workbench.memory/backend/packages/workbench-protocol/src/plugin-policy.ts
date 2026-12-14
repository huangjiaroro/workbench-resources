import {WorkbenchError} from './index.ts';

export function pluginRetirement(id:string){
  if(id==='local-media')return {replacementId:'media',message:'local-media 已退役。请完整卸载旧插件，再安装 media 并按需要启用；卸载会清理旧配置及引用，历史任务所需快照保留。'};
}

/** Historical snapshots remain readable; retired identities cannot enter new work. */
export function assertActivePlugin(id:string):void {
  const retirement=pluginRetirement(id);
  if(retirement)throw new WorkbenchError('plugin_retired',retirement.message,409);
}
