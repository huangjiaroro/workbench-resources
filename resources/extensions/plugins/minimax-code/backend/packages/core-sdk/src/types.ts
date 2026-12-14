import type {CoreId} from './core-registry.ts';
import type {ExecutionPlan} from '../../workbench-protocol/src/execution-plan.ts';
import type {RunUsage} from '../../workbench-protocol/src/token-usage.ts';
export type {CoreId} from './core-registry.ts';
export type ExecutionAccessMode = 'restricted' | 'full-access';

/** Locators only; host-side path validation does not belong in shared UI types. */
export type RuntimePaths = Readonly<{
  WB_DATA: string;
  WB_SESSION_ROOT: string;
  WB_PROJECT_ROOT?: string;
  WB_TASK_ROOT: string;
}>;

export type ModelSelection = Readonly<{ model: string | null; reasoningEffort: string | null }>;
/** Native is implicit in stored configurations created before General was introduced. */
export type GeneralHarness = Readonly<{ mode: 'general'; digest: string; baseInstructions: string }>;
export type CoreExecutionConfig = ModelSelection & Readonly<{ coreId: CoreId;
  requestedModel: string | null; accessMode: ExecutionAccessMode;
  connection?: Readonly<{sourcePath:string;revision:string}>;clientRevision?:string;
  /** Exact admitted extension package for this task; never select a different version implicitly. */
  enginePackageDigest?:string;
  /** Display provenance captured when admitted; never used to grant access. */
  engineProvider?:Readonly<{name:string;publisher:string}>;
  employeeExecutionLocked?: true;
  harness?: GeneralHarness;
  harnessAlternates?: Readonly<Partial<Record<CoreId, GeneralHarness>>> }>;
export type CoreModel = Readonly<{
  id: string; displayName: string; isDefault: boolean;
  defaultReasoningEffort: string | null;
  supportedReasoningEfforts: ReadonlyArray<{ reasoningEffort: string; description: string }>;
  effortSource: 'protocol' | 'model-variant' | 'unreported';
}>;

export type CoreRunEvent = Readonly<
  {type: 'session'; nativeSessionId: string; nativeTurnId?: string} |
  {type: 'progress'; phase: 'initializing' | 'preparing' | 'waiting_response' | 'generating'} |
  /** A native error notification is diagnostic; only the terminal receipt decides the Run outcome. */
  {type: 'warning'; message: string; willRetry: boolean} |
  {type: 'plan'; plan: ExecutionPlan} |
  {type: 'usage'; usage: RunUsage} |
  {type: 'subagent'; itemId: string; activity: 'started' | 'interacted' | 'interrupted' | 'completed'; agentPath: string} |
  {type: 'message'; itemId: string; text: string; phase: 'thinking' | 'commentary' | 'final_answer' | null; status: 'streaming' | 'completed'} |
  {type: 'tool'; itemId: string; name: string; status: 'running' | 'succeeded' | 'failed';
    args?: unknown; result?: unknown; errorText?: string; durationMs?: number}
>;

export type CoreRunInput = Readonly<{
  /** Authoritative organization scope for background execution. */
  organizationId?:string;
  prompt: string;
  /** Exact per-turn locators, also injected into native command environments. */
  pathEnvironment?: RuntimePaths;
  sessionTitle?: string;
  sessionDirectory: string;
  /** Authorized immutable package roots for native workspace permission checks. */
  skillDirectories?: readonly string[];
  /** Refresh native skill discovery before this input, retaining the native session ID. */
  refreshSkills?:boolean;
  /** Organization tool packages and task-private configuration, available to native tools. */
  toolDirectories?:readonly string[];
  /** Prepared commands from the exact plugin snapshots for this session. */
  commandDirectories?:readonly string[];
  /** Only these task-owned locations may receive native script outputs in restricted mode. */
  writableDirectories?:readonly string[];
  /** Work-owned business directories; write destinations are conveyed per task in the prompt. */
  projectDirectories?: readonly string[];
  nativeSessionId?: string;
  forkFrom?: Readonly<{ sessionId: string; turnId: string }>;
  /** System evidence sessions have no native write or business-tool authority. */
  evidenceOnly?: boolean;
  allowedWorkbenchTools?: readonly string[];
  /** Trusted system providers supply their own business-tool contracts. */
  toolDefinitions?: readonly import('./workbench-tools.ts').ToolDefinition[];
  model?: string | null;
  reasoningEffort?: string | null;
  accessMode?: ExecutionAccessMode;
  connection?: Readonly<{sourcePath:string;revision:string}>;
  clientRevision?:string;
  harness?: GeneralHarness;
  toolServer?: Readonly<{ port: number; token: string; pathRoots?: RuntimePaths }>;
  signal?: AbortSignal;
  onEvent?: (event: CoreRunEvent) => void;
  /** Native acknowledgement or a response to this input; never merely a session ID or a write attempt. */
  onInputAccepted?: (nativeSessionId:string) => void;
  /** Release Run authority after execution settlement or transport failure, before process cleanup. */
  onTurnEnd?: () => void;
  /** Register in-turn input delivery; resolving means the engine accepted this input, not that it finished handling it. */
  onMessageReceiver?: (receive: (text: string) => Promise<void>) => void;
}>;

/** Only confirmed failures qualify. Retry scheduling and session reuse are independent. */
export type CoreFailure = Readonly<{
  kind: 'capacity' | 'rate_limit' | 'unavailable' | 'quota' | 'authentication' | 'execution' | 'session_unavailable';
  /** Whether the adapter permits reusing the original session after this failure. */
  resumeSession: boolean;
}>;

export type CoreRunResult = Readonly<{
  nativeSessionId: string;
  nativeTurnId: string;
  status: 'completed' | 'interrupted' | 'failed' | 'outcome_unknown';
  text: string;
  errorText?: string;
  failure?: CoreFailure;
}>;

/** Engine-specific mechanics only. Host scope and file authority are not delegated. */
export type NativeWorkspacePolicy = Readonly<{
  skillNamespace?: string;
  writableAdditionalRootsOnly?: boolean;
  freshAfterFailedTurn?: boolean;
  windowsCommandBridge?: boolean;
  inspectWrite?: (name:string,args:unknown)=>{path?:string;content?:string}|undefined;
}>;
export interface CoreAdapter {
  readonly workspacePolicy?: NativeWorkspacePolicy;
  readonly id: CoreId;
  run(input: CoreRunInput): Promise<CoreRunResult>;
  /** Read persisted evidence only: the exact turn was interrupted and has no unfinished native operations. */
  confirmInterruptedTurn?(input: {nativeSessionId: string; nativeTurnId: string}): Promise<boolean>;
  runtimeStatus?(): Record<string, unknown>;
  /** Release only these idle Workbench workspaces before their files are removed. */
  forgetSessions?(input: {sessionRoots: readonly string[]; nativeSessionIds: readonly string[]; stageNativeFile?: (id: string, path: string) => void}): Promise<void>;
  purgeStagedNativeSessions?(files: readonly {id: string; path: string}[]): Promise<void>;
  close?(): Promise<void>;
}
