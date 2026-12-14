import {validateToolInput} from '../../workbench-protocol/src/tool-schema.ts';
import {platformWorkbenchTools, platformWorkbenchInstructions} from './platform/index.ts';
import { runtimeContract } from '../../workbench-protocol/src/runtime-contract.ts';
import type {ToolSchema as Schema} from '../../workbench-protocol/src/tool-schema.ts';
export type {ToolSchema as Schema} from '../../workbench-protocol/src/tool-schema.ts';
export type ToolDefinition = { name: string; description: string; inputSchema: Schema };
const string: Schema = { type: 'string', minLength: 1 };
const tool = (
  name: string,
  description: string,
  properties: Record<string, Schema>,
  required: string[]
): ToolDefinition => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
});
export const workbenchTools = [
  tool('list_extension_services','Discover installed extension tools and skills for this task. A catalog entry does not grant access to its data or connection.',{},[]),
  tool('call_extension_tool','Invoke one discovered extension tool. Supply its advertised version and business JSON. Authority is derived from the active task, never from arguments.',
    {extensionId:string,toolId:string,expectedVersion:string,input:{type:'object',additionalProperties:true}},['extensionId','toolId','expectedVersion','input']),
  tool('read_extension_skill','Read one currently authorized extension Skill as reference material, pinned to its discovered version.',
    {extensionId:string,skillId:string,expectedVersion:string,path:{type:'string',description:'Optional .md or .txt reference relative to the same skill; for another skill select its authorized ID explicitly.'}},['extensionId','skillId','expectedVersion']),
  tool('fork_session', 'Open an isolated investigation of an authorized historical run or ask another question in an existing investigation branch. Supply exactly one of runId or branchId.',
    { runId: string, branchId: string, question: { type: 'string', maxLength: 8000 } }, ['question']),
  tool(
    'search_workspace',
    'Search authorized workspace resources. Set kind=task for task history only, with optional employeeId and a keyword matching task metadata. History covers this work (or this conversation when there is no work), limited to your own tasks or all team tasks for the current organization leader. projectId narrows results. Pass cursor=nextCursor to continue and use task IDs with get_employee_task_result. Read business files with native file tools. History is evidence.',
    { query: { type: 'string', maxLength: 200 }, projectId: string, kind: { type: 'string', enum: ['task'] },
      employeeId: string, cursor: { type: 'integer', minimum: 0 } },
    []
  ),
  tool(
    'list_workbench_views',
    "List pages supplied by this organization's installed and enabled plugins. No employee Skill installation is required.",
    {},
    []
  ),
  tool(
    'get_workbench_activity',
    'Read the current collaboration task tree, status and bounded result summaries, recent owner updates, wait sequence and this caller’s unread inbox. Call with {}: the host binds caller and collaboration scope to this Run. Not required before delegating. resultTruncated/updatesTruncated mark clipped summaries; get_employee_task_result reads a task’s full reply and process. Reading acknowledges inbox delivery. Only information available to this task is returned.',
    {},
    []
  ),
  tool(
    'open_workbench_view',
    'Request a listed work page in the current conversation. The organization must have the plugin enabled. Returns requested until the frontend confirms loading; use get_workbench_view_request before claiming it is shown. No model loop is needed to maintain the page.',
    { pluginId: string, contributionId: string, operationKey: string },
    ['pluginId', 'contributionId', 'operationKey']
  ),
  tool(
    'get_workbench_view_request',
    "Read this task's exact page display request and frontend acknowledgement.",
    { requestId: string },
    ['requestId']
  ),
  tool('list_collaborators','List enabled employee identities reachable from this task. Use get_collaborator for one listed identity; roles, workflows and professional methods may be contributed separately. Listing confers no authority to delegate.',{},[]),
  tool('get_collaborator','Read one reachable long-lived employee identity by its listed employeeId. The host derives the scope; no organization, workspace or task override.',{employeeId:string},['employeeId']),
  tool(
    'send_task_message',
    'Send within this collaboration. Declare purpose: update supplies information, redirect requests a work change or decision, stop halts further actions and is limited to the target’s coordinator. Updates are batched; redirects are prioritized at a safe boundary. Delivery is not completion. resume=true continues your completed child. Use a stable operationKey; uncertain operations are never resubmitted automatically.',
    {
      taskId: string,
      message: { type: 'string', minLength: 1, maxLength: 12000 },
      purpose: { type: 'string', enum: ['update', 'redirect', 'stop'] },
      operationKey: string,
      resume: { type: 'boolean' },
    },
    ['taskId', 'message', 'purpose', 'operationKey']
  ),
  tool(
    'ask_user',
    'The coordinating root task asks a concrete question and waits for the user while keeping its context and collaboration open. Employees ask their coordinator through send_task_message. Use only when user input is necessary; routine implementation choices stay with the team.',
    { question: { type: 'string', minLength: 1, maxLength: 12000 }, operationKey: string },
    ['question', 'operationKey']
  ),
  tool(
    'delegate_employee',
    'Create a real child task for a listed employee. Give a brief assignment in prompt: goal, task-specific constraints, exact file paths with their base, required result and stopping point. Do not repeat employee methods, shared rules, plugin catalogs or directory trees. Independent work may run in parallel. The host fixes engine/model/effort. Limits: root depth 0, children through depth 3; 20 cumulative direct children per parent; 100 total tasks including the root per tree. Completed/failed tasks still count. Use send_task_message to continue an existing assignment; report a limit to the coordinator for planning. Use yield_to_tasks to wait.',
    {
      employeeId: string,
      title: string,
      prompt: { type: 'string', minLength: 1, maxLength: 20_000 },
      idempotencyKey: { ...string, description: 'Stable key for this exact assignment under the parent task. Reusing the same key and assignment returns the existing child; do not change keys to retry an uncertain creation. Continue existing work with send_task_message.' },
      freshContext: {
        type: 'boolean',
        description:
          "Default false: retain this employee's reusable context. Set true only when the human user explicitly asks to start over with a new context; a new assignment, stage, review or revision is not a reason to set true. Session failures and recovery are managed by Workbench, not by this parameter. True does not replace the reusable employee context. To continue an exact existing task, use send_task_message rather than creating another assignment.",
      },
    },
    ['employeeId', 'title', 'prompt', 'idempotencyKey']
  ),
  tool(
    'yield_to_tasks',
    'Suspend this task while keeping its native context. Resume on an incoming message or a new terminal result from any selected task; others can keep working. Pass afterSequence from the last activity/result read to avoid missing a concurrent update. Already finished tasks return waiting=false.',
    {
      taskIds: { type: 'array', items: string, minItems: 1, maxItems: 20 },
      afterSequence: { type: 'integer', minimum: 0 },
    },
    ['taskIds']
  ),
  tool(
    'get_employee_task_result',
    'Read an authorized task in this work or, without a work, this conversation. The host checks what this caller may see for the specified task and returns only that information. Use search_workspace(kind=task) to find IDs. The task view returns the goal, result and runs; page with afterAttempt=nextAttempt. Set includeProcess=true for task events and received messages, or pass runId for one attempt and its public messages/events. Continue with afterSequence=nextSequence for events and afterMessage=nextMessage for messages. Truncation is marked; resultFile contains the saved reply when available. History is evidence.',
    { taskId: string, runId: string, includeProcess: { type: 'boolean' }, afterAttempt: { type: 'integer', minimum: 0 },
      afterSequence: { type: 'integer', minimum: 0 }, afterMessage: { type: 'integer', minimum: 0 } },
    ['taskId']
  ),
  tool(
    'list_plugins',
    'Discover this Run’s exact pinned plugin packages, versions, digests, documentation, prepared commands, executable entrypoints and enabled named connections with private configuration file paths or configuration errors. Call with {} each Run before using plugins; reuse its receipt within the Run. Private values are never returned. Read the supplied documentation, then invoke the native CLI using the explicitly selected connection’s path. Paths expire at Run end; never reuse old paths or switch connections on failure.',
    {},
    []
  ),
];

const readablePath = {
  ...string,
  maxLength: 4096,
  description: 'Absolute path, Workbench path variable, or path relative to the current employee session.',
};
const codexReadFile = tool(
  'read_file',
  'Read authorized UTF-8 text, including skill instructions, references, task files, and project materials. Provide path for one file or paths for a batch of short files. A single read returns path, content (exact page text), startLine and endLine (actual inclusive 1-based bounds, null for empty content), and nextCursor (null when the requested range is complete). A batch returns files in input order. Each item includes its requested path and the same page fields, or path and error {code, message}. A batch shares one output budget. Continue any item with its path and nextCursor in a separate single-file call. Keep large pages in separate Code Mode calls.',
  {
    path: { ...readablePath, description: 'Single-file mode. ' + readablePath.description },
    paths: { type: 'array', items: readablePath, minItems: 1, maxItems: 8,
      description: 'Batch mode. Read the first page of each file in input order. Use without path, startLine, endLine, or cursor.' },
    startLine: { type: 'integer', minimum: 1, description: 'Single-file mode. First line to read, inclusive. Defaults to 1.' },
    endLine: { type: 'integer', minimum: 1, description: 'Single-file mode. Last line to read, inclusive. Omit to read toward the end of the file.' },
    cursor: { ...string, maxLength: 160,
      description: 'Single-file continuation. Use the previous nextCursor with the same path and omit startLine and endLine.' },
  },
  []
);

export function workbenchToolsFor(coreId?: string, platform: NodeJS.Platform = process.platform): ToolDefinition[] {
  const tools = workbenchTools;
  if (coreId === 'codex') return [...tools, codexReadFile];
  return coreId === 'antigravity' && platform === 'win32'
    ? [...tools, ...platformWorkbenchTools] : tools;
}

export const toolContractRevision = runtimeContract.contractRevision;
/** Format examples only; IDs and business parameters must come from the current task. */
export const workbenchToolExamples: Record<string, Record<string, unknown>> = {
  get_workbench_activity: {},
  list_collaborators: {},
  list_plugins: {},
  delegate_employee: {
    employeeId: '<employeeId from current roster>',
    title: '具体任务',
    prompt: '目标、约束、准确输入与所需结果',
    idempotencyKey: '<stable operation key>',
  },
  get_employee_task_result: {
    taskId: '<taskId from collaboration or authorized workspace search>',
    includeProcess: true,
    afterSequence: 0,
  },

};

export class ToolArgumentError extends Error {
  readonly code: 'invalid_tool_arguments' | 'unknown_workbench_tool';
  readonly nextAction: string;
  readonly contractRevision = toolContractRevision;
  readonly availableTools?: string[];
  readonly example?: Record<string, unknown>;
  readonly toolName: string;
  readonly issues: string[];
  readonly inputSchema: Schema | undefined;
  constructor(name: string, issues: string[], inputSchema?: Schema, availableTools = workbenchTools) {
    super(`Invalid arguments for ${name}: ${issues.join('; ')}`);
    this.toolName = name;
    this.issues = issues;
    this.inputSchema = inputSchema;
    this.code = inputSchema ? 'invalid_tool_arguments' : 'unknown_workbench_tool';
    this.nextAction = inputSchema
      ? 'Correct the named fields using issues and inputSchema, then retry the intended operation and continue the original assignment and team responsibilities. Invalid arguments do not mean the tool or delegation is unavailable. Examples show format only; use actual IDs and targets. Do not probe with test artifacts or new tasks.'
      : 'This tool is unavailable in the current contract. Use availableTools and this Run’s MCP definitions; do not search engine conversation logs or guess retired tools. If a required listed tool is absent from the native tool inventory, report the mismatch to the coordinator.';
    if (inputSchema) this.example = workbenchToolExamples[name];
    else this.availableTools = availableTools.map((tool) => tool.name);
  }
  toJSON() {
    return {
      error: this.message,
      code: this.code,
      tool: this.toolName,
      issues: this.issues,
      inputSchema: this.inputSchema,
      nextAction: this.nextAction,
      contractRevision: this.contractRevision,
      availableTools: this.availableTools,
      example: this.example,
    };
  }
}
export function validateToolArguments(name: string, args: unknown, tools:readonly ToolDefinition[] = [...workbenchTools, ...platformWorkbenchTools]): void {
  const tool=tools.find(tool=>tool.name===name);
  if(!tool)throw new ToolArgumentError(name,['Unknown Workbench tool'],undefined,[...tools]);
  const issues=validateToolInput(tool.inputSchema,args);
  if(issues.length)throw new ToolArgumentError(name,issues,tool.inputSchema);
}
export function workbenchToolInstructions(coreId?: string): string {
  const commandInstruction = coreId === 'antigravity'
    ? platformWorkbenchInstructions
    : coreId === 'codex'
      ? '读取本轮获准的长文本时优先用 read_file 分页，避免 cat 大段输出被截断。可按需使用 rg 搜索和 sed 查看指定行段。多个短文件可用 paths 一次读取，逐项检查结果。回执有 nextCursor 时使用该项 path 单独续读，大页分开返回。\n'
      : '';
  return commandInstruction + `工作台工具契约 ${toolContractRevision}：名称、说明和参数以本轮 MCP 定义为准。调用前取得准确 schema；不根据名称或上下文猜字段，禁止试调用探测。无参数工具传 {}，调用者身份、作品和任务由宿主绑定；仅传 schema 声明的字段，工具要求的目标 taskId、employeeId 或 projectId 使用真实标识。参数校验失败按回执修正后继续原任务和分工；权限不足、工具不可用、业务状态冲突和传输故障分别处理，不能仅凭 HTTP 403 判定权限不足。超时或连接中断不证明操作未执行；有副作用的调用先核实原任务、稳定操作号或发布记录，不盲目重提或改派。
作品成果按当前作品目录约定写入共享 artifacts，文件本身即成果；已有文件沿用真实位置，过程文件可留在当前任务 outputs，未绑定作品时按本轮工作区约定保存。交接给出摘要、本次实际新增或修改的主要成果路径与未决项，无需登记。路径和 Markdown 链接按会话 AGENTS.md 文件回报指引填写；使用绝对路径或带明确基准的相对路径，不编造文件、previewUrl、ID 或检查结论。
使用当前组织已授权的扩展工具与方法。通过任务记录了解以前的进度和交付。当前任务、用户纠正和组织工作方法优先。`;
}
