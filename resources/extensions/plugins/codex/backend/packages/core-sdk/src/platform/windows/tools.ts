import type { ToolDefinition } from '../../workbench-tools.ts';
const string = { type: 'string', minLength: 1 } as const;
export const windowsCommandTool: ToolDefinition = {
  name: 'run_windows_command',
  description:
    'Windows + Antigravity only. Prefer this Workbench tool over the engine built-in run_command for noninteractive commands. Runs a Windows PowerShell 5.1 script synchronously with empty stdin and persistent output logs; the current turn waits for the final process exit code, including long commands. No background handoff. timeoutSeconds defaults to 0 (no execution deadline). Stop/pause cancels the owned process tree. Use a stable operationKey: identical retries retrieve the original execution, never submit it again. An interrupted/unknown execution may have already submitted remote work; inspect its original receipt before proceeding. This host command does not inherit the engine sandbox.',
  inputSchema: {
    type: 'object',
    properties: {
      commandLine: {
        ...string,
        maxLength: 200_000,
        description:
          'PowerShell script. Use $env:WB_TASK_ROOT and other supplied environment variables for runtime paths.',
      },
      workingDirectory: {
        ...string,
        description: 'Absolute working directory; defaults to the current task work directory.',
      },
      timeoutSeconds: {
        type: 'integer',
        minimum: 0,
        description: 'Execution deadline in seconds, 0 means unlimited (default). Maximum 2147483.',
      },
      operationKey: {
        ...string,
        maxLength: 200,
        description:
          'Stable identifier for this command within the current task. Reuse only for the identical command.',
      },
    },
    required: ['commandLine', 'operationKey'],
    additionalProperties: false,
  },
};
export const platformWorkbenchTools = [windowsCommandTool];
export const platformWorkbenchInstructions =
  'Windows 命令优先使用 Workbench 的 run_windows_command，不使用引擎内置 run_command。该工具同步等待最终退出结果，timeoutSeconds=0 表示不限总执行时长；等待期间本任务仍在执行，不要宣布完成或转交后台等待唤醒。每条命令使用稳定 operationKey；中断或未知结果先核对原回执，不重提外部生成。\n';
