import {execFileSync,type ChildProcess} from 'node:child_process';
import type {ProcessIdentity} from '../contract.ts';
export const ownedProcessOptions={detached:false,windowsHide:true};
export function signalProcess(child:ChildProcess,kind:NodeJS.Signals):void {
  if(!child.pid||child.exitCode!==null||child.signalCode!==null)return;
  try{execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000,stdio:'ignore'});}catch{child.kill(kind);}
}
// The desktop's Job Object is the final boundary for descendants surviving their CLI parent.
export function processSnapshot():ProcessIdentity[]{return [];}
export function killProcessIdentities(_identities:ProcessIdentity[]):void{}
