import {execFileSync,type ChildProcess} from 'node:child_process';
import type {ProcessIdentity} from '../contract.ts';
export const ownedProcessOptions={detached:true,windowsHide:true};
export function signalProcess(child:ChildProcess,kind:NodeJS.Signals):void{if(child.pid)try{process.kill(-child.pid,kind);}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')console.error('Cannot stop owned process',child.pid,(error as NodeJS.ErrnoException).code);}}
export function processSnapshot():ProcessIdentity[] {
  try{
    const output=execFileSync('/bin/ps',['-axo','pid=,ppid=,pgid=,stat=,lstart='],{encoding:'utf8',timeout:1000});
    return output.split('\n').flatMap(line=>{
      const fields=line.trim().split(/\s+/);
      if(fields.length!==9||fields[3].startsWith('Z'))return [];
      const [pid,parent,group]=fields.slice(0,3).map(Number);
      if(![pid,parent,group].every(Number.isSafeInteger)||pid<1||parent<0||group<1)return [];
      return [{pid,parent,group,started:fields.slice(4).join(' ')}];
    });
  }catch(error){console.error('Cannot inspect owned processes',(error as NodeJS.ErrnoException).code);return [];}
}

export function killProcessIdentities(shutdownDescendants:ProcessIdentity[]):void{
  const current=processSnapshot();
  const identities=new Map(shutdownDescendants.map(child=>[child.pid,child.started]));
  const signalled=new Set<number>();
  for(const child of current){
    // Recheck the OS identity, and never kill a process group shared with the daemon or desktop.
    if(identities.get(child.pid)!==child.started)continue;
    const target=identities.has(child.group)?-child.group:child.pid;
    if(signalled.has(target))continue;signalled.add(target);
    try{process.kill(target,'SIGKILL');}catch(error){
      if((error as NodeJS.ErrnoException).code!=='ESRCH')console.error('Cannot stop owned process',child.pid,(error as NodeJS.ErrnoException).code);
    }
  }
}
