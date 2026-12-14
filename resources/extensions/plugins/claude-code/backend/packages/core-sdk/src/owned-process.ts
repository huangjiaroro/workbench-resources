import {spawn,type ChildProcess,type ChildProcessWithoutNullStreams,type ChildProcessByStdio,type SpawnOptions,type SpawnOptionsWithoutStdio,type SpawnOptionsWithStdioTuple,type StdioPipe,type StdioNull} from 'node:child_process';
import type {Readable} from 'node:stream';
import {ownedProcessOptions,signalProcess,processSnapshot,killProcessIdentities} from './platform/index.ts';
import type {ProcessIdentity} from './platform/contract.ts';

const children=new Set<ChildProcess>();
let stopping=false;
let shutdownDescendants:ProcessIdentity[]=[];

/** Owned children have their own process group, including native tool descendants. */
export function spawnOwned(command:string,args:readonly string[],options:SpawnOptionsWithoutStdio|SpawnOptionsWithStdioTuple<StdioPipe,StdioPipe,StdioPipe>):ChildProcessWithoutNullStreams;
export function spawnOwned(command:string,args:readonly string[],options:SpawnOptionsWithStdioTuple<StdioNull,StdioPipe,StdioPipe>):ChildProcessByStdio<null,Readable,Readable>;
export function spawnOwned(command:string,args:readonly string[],options:SpawnOptions):ChildProcess;
export function spawnOwned(command:string,args:readonly string[],options:SpawnOptions):ChildProcess {
  if(stopping)throw new Error('Workbench runtime is stopping');
  const child=spawn(command,args,{...options,...ownedProcessOptions});
  children.add(child);
  child.once('close',()=>{
    // A CLI can exit before its tool children. Retire the whole owned group.
    if(ownedProcessOptions.detached)signal(child,'SIGKILL');children.delete(child);
  });
  return child;
}
export function terminateOwnedProcess(child:ChildProcess,kind:NodeJS.Signals='SIGKILL'):void {signal(child,kind);}
function signal(child:ChildProcess,kind:NodeJS.Signals):void {signalProcess(child,kind);}
export function beginProcessShutdown():void {
  if(stopping)return;stopping=true;
  // Capture before closing the Core: tool children may use a different group and become orphans.
  const all=processSnapshot(),pids=new Set([process.pid]);
  for(let before=-1;before!==pids.size;){
    before=pids.size;for(const child of all)if(pids.has(child.parent))pids.add(child.pid);
  }
  shutdownDescendants=all.filter(child=>child.pid!==process.pid&&pids.has(child.pid));
}
export function killOwnedProcesses():void {
  for(const child of children)signal(child,'SIGKILL');
  killProcessIdentities(shutdownDescendants);
}
