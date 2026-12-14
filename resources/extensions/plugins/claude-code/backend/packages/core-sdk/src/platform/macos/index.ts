import {symlinkSync,chmodSync} from 'node:fs';
export function protectDataDirectory(path:string):void {chmodSync(path,0o700);}
export function linkPackageDirectory(target:string,path:string):void {symlinkSync(target,path,'dir');}
export function policyHookCommand(args:readonly string[]):string {
  return args.map(value=>"'"+value.replaceAll("'","'\\''")+"'").join(' ');
}

export {ownedProcessOptions,signalProcess,processSnapshot,killProcessIdentities} from './process.ts';
export const platformWorkbenchTools = [];
export const platformWorkbenchInstructions = '';
