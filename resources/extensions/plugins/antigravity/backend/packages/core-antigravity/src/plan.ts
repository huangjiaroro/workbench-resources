import {constants, readFileSync, lstatSync, watchFile, unwatchFile} from 'node:fs';
import {join} from 'node:path';
import {executionPlan, type ExecutionPlan, type PlanStep} from '../../workbench-protocol/src/execution-plan.ts';

/** Antigravity's native task artifact uses [/] for a step in progress. */
export function taskPlan(markdown: string): ExecutionPlan {
  const steps: PlanStep[] = [];
  let fence: string | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {if (!fence) fence = marker[0]; else if (marker[0] === fence) fence = undefined; continue;}
    if (fence) continue;
    const item = /^\s*[-*+]\s+\[([ xX/])\]\s+(.+?)\s*$/.exec(line);
    if (item) steps.push({text: item[2]!.replace(/\s*<!--\s*id:\s*\S+\s*-->\s*$/, ''), status: item[1] === '/' ? 'in_progress' : item[1]!.toLowerCase() === 'x' ? 'completed' : 'pending'});
  }
  return executionPlan({steps});
}

export function observeTaskPlan(artifactsDirectory: string, sessionId: string,
  onPlan: (plan: ExecutionPlan) => void, onError: () => void): {path: string; read: () => void; close: () => void} {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(sessionId)) throw new Error('Invalid Antigravity plan session');
  const path = join(artifactsDirectory, sessionId, 'task.md');
  let signature: string | undefined, lastError = false;
  const read = () => {
    try {
      const stat = lstatSync(path, {throwIfNoEntry: false});
      if (!stat && signature === undefined) return;
      if (stat && (!stat.isFile() || stat.size > 100_000)) throw new Error('Invalid Antigravity task artifact');
      const plan = stat ? taskPlan(readFileSync(path, {encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW})) : {steps: []};
      const next = JSON.stringify(plan);
      if (next !== signature) {signature = next; onPlan(plan);}
      lastError = false;
    } catch {
      if (!lastError) {lastError = true; onError();}
    }
  };
  watchFile(path, {interval: 250, persistent: false}, read);
  return {path, read, close: () => unwatchFile(path, read)};
}
