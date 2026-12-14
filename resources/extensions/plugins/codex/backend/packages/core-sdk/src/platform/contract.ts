import type {ChildProcess,SpawnOptions} from 'node:child_process';
import type {ToolDefinition} from '../workbench-tools.ts';
export type ProcessIdentity={pid:number;parent:number;group:number;started:string};
export interface HostPlatform {
  platformWorkbenchTools: ToolDefinition[];
  platformWorkbenchInstructions: string;
  linkPackageDirectory(target:string,path:string):void;
  policyHookCommand(args:readonly string[]):string;
  protectDataDirectory(path:string):void;
  ownedProcessOptions:Pick<SpawnOptions,'detached'|'windowsHide'>;
  signalProcess(child:ChildProcess,kind:NodeJS.Signals):void;
  processSnapshot():ProcessIdentity[];
  killProcessIdentities(identities:ProcessIdentity[]):void;
}
