import {executionPlan, type ExecutionPlan, type PlanStep} from '../../workbench-protocol/src/execution-plan.ts';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

const taskTools = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']);
export const isPlanTool = (name: string) => taskTools.has(name);

function resultValue(result: any): any {
  if (Array.isArray(result)) result = result.filter(block => block.type === 'text').map(block => block.text).join('\n');
  if (typeof result === 'string') {try {return JSON.parse(result);} catch {return result;}}
  return result;
}

/** Task tools patch a session-wide list; emit a complete snapshot only after success. */
export class ClaudePlan {
  #tasks = new Map<string, PlanStep>();
  readonly #directory?: string;
  #loaded = false;
  constructor(directory?: string) {this.#directory = directory;}
  #load(): void {
    if (this.#loaded) return;
    if (this.#directory) {
      let files: string[];
      try {files = readdirSync(this.#directory);} catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        files = [];
      }
      const tasks = files.filter(file => file.endsWith('.json')).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(file => {
        const task = JSON.parse(readFileSync(join(this.#directory!, file), 'utf8'));
        if (typeof task.id !== 'string' || !task.id) throw new Error('Invalid Claude task ID');
        return {id: task.id, text: task.subject, status: task.status};
      });
      const plan = executionPlan({steps: tasks});
      this.#tasks = new Map(plan.steps.map(step => [step.id!, step]));
    }
    this.#loaded = true;
  }
  record(name: string, input: any, output: unknown): ExecutionPlan | undefined {
    if (!isPlanTool(name)) return;
    const result = resultValue(output);
    if (name === 'TodoWrite') return executionPlan({steps: input?.todos?.map((todo: any) => ({text: todo.content, status: todo.status}))});
    // The CLI keeps Task tools across process retirement. Recover their titles
    // before applying a status-only TaskUpdate from a resumed native session.
    this.#load();
    const next = new Map(this.#tasks);
    if (name === 'TaskCreate') {
      const id = result?.task?.id ?? (typeof result === 'string' ? /^Task #([^\s]+) created successfully:/.exec(result)?.[1] : undefined);
      if (typeof id !== 'string' || !id) throw new Error('TaskCreate result has no task ID');
      next.set(id, {id, text: input.subject, status: 'pending'});
    } else if (name === 'TaskUpdate') {
      if (result?.success === false) return;
      const id = input.taskId;
      if (typeof id !== 'string' || !id) throw new Error('TaskUpdate has no task ID');
      if (input.status === 'deleted') next.delete(id);
      else {
        const previous = next.get(id);
        if (!previous && !input.subject) return;
        next.set(id, {id, text: input.subject ?? previous?.text, status: input.status ?? previous?.status ?? 'pending'});
      }
    } else {
      const tasks = name === 'TaskList' ? result?.tasks : result?.task ? [result.task] : undefined;
      if (!Array.isArray(tasks)) return;
      if (name === 'TaskList') next.clear();
      for (const task of tasks) {
        if (typeof task.id !== 'string' || !task.id) throw new Error('Invalid Claude task ID');
        next.set(task.id, {id: task.id, text: task.subject, status: task.status});
      }
    }
    const plan = executionPlan({steps: [...next.values()]});
    this.#tasks = next;
    return plan;
  }
}
