import {CorePreparationError,preparationError} from '../../core-sdk/src/failure.ts';
import {policyHookCommand} from '../../core-sdk/src/platform/index.ts';
import {pluginCommandPath} from '../../core-sdk/src/command-environment.ts';
import {mkdirSync,writeFileSync,renameSync,realpathSync,readdirSync,readFileSync} from 'node:fs';
import {join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {homedir} from 'node:os';
import type {CoreAdapter,CoreRunInput,CoreRunResult} from '../../core-sdk/src/types.ts';
import {ToolLease} from '../../core-sdk/src/tool-lease.ts';
import {workbenchTools} from '../../core-sdk/src/workbench-tools.ts';
import {executionAccessMode} from '../../core-sdk/src/execution-access.ts';
import {assertPinnedClient,clientRevision} from '../../core-sdk/src/client-revision.ts';
import {loadClaudeConnection,defaultClaudeSettingsPath,claudeEfforts} from './connection.ts';
import {ClaudeCodeSession} from './session.ts';
import {projectGeneralOutputStyle} from './harness.ts';

const baseEnvironment=()=>Object.fromEntries(['USERPROFILE','HOMEDRIVE','HOMEPATH','COMSPEC','PATHEXT','HOME','USER','LOGNAME','SHELL','PATH','LANG','LC_ALL','LC_CTYPE','TMPDIR','TMP','TEMP','TZ','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','SSL_CERT_FILE','SSL_CERT_DIR','NODE_EXTRA_CA_CERTS','SYSTEMROOT','WINDIR','APPDATA','LOCALAPPDATA'].flatMap(key=>process.env[key]===undefined?[]:[[key,process.env[key]!]]));
export type ClaudePoolOptions={maxProcesses?:number;maxIdle?:number;idleMs?:number};
type Policy={active:boolean;sessionId:string;mode:string;evidenceOnly?:boolean;cwd:string;roots:string[];denied:string[];skills:string[];tools:string[];writable:string[];sandbox:boolean};
type Entry={session:ClaudeCodeSession;lease:ToolLease;config:string;policy:Policy;policyPath:string;busy:boolean;lastUsed:number;closing?:Promise<void>};

function writeJson(path:string,value:unknown){
  const temporary=`${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary,JSON.stringify(value),{mode:0o600});renameSync(temporary,path);
}
function mountedSkills(directory:string){try{return readdirSync(join(directory,'.agents','skills')).sort();}catch{return [];}}

function inspectNativeWrite(name:string,args: unknown): { path?: string; content?: string } | undefined {
  if(name!=='Write')return;
  if (typeof args === 'string') {
    // The stream can end after a complete path but before the JSON arguments finish.
    const path = /^(?:\{\s*)"file_path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(args)?.[1];
    try {
      return path ? { path: JSON.parse(path) } : {};
    } catch {
      return {};
    }
  }
  const data = args as { file_path?: unknown; content?: unknown } | null;
  return {
    path: typeof data?.file_path === 'string' ? data.file_path : undefined,
    content: typeof data?.content === 'string' ? data.content : undefined,
  };
}

/** A bounded pool of employee conversations; a live CLI never changes its owner. */
export class ClaudeCodeAdapter implements CoreAdapter{
  readonly workspacePolicy = {skillNamespace:'.claude',inspectWrite:inspectNativeWrite};
  readonly id='claude-code' as const;
  readonly #command:string;readonly #directory:string;readonly #source:()=>string;
  readonly #entries=new Map<string,Entry>();
  readonly #maxProcesses:number;readonly #maxIdle:number;readonly #idleMs:number;
  readonly #reaper:ReturnType<typeof setInterval>;
  #setup:Promise<unknown>=Promise.resolve();
  #closed=false;
  constructor(command='claude',directory=join(homedir(),'.zero-point-workbench','runtime','claude-code'),source:()=>string=defaultClaudeSettingsPath,options:ClaudePoolOptions={}){
    this.#command=command;this.#directory=directory;this.#source=source;
    this.#maxProcesses=options.maxProcesses??4;this.#maxIdle=options.maxIdle??2;this.#idleMs=options.idleMs??300_000;
    if(!Number.isSafeInteger(this.#maxProcesses)||this.#maxProcesses<1||!Number.isSafeInteger(this.#maxIdle)||this.#maxIdle<0||this.#maxIdle>=this.#maxProcesses||!Number.isSafeInteger(this.#idleMs)||this.#idleMs<0)throw new Error('Invalid Claude Code pool limits');
    this.#reaper=setInterval(()=>{void this.#exclusive(()=>this.#trim()).catch(()=>{});},Math.max(10,Math.min(30_000,this.#idleMs)));
    this.#reaper.unref();
  }
  runtimeStatus(){
    const sessions=[...this.#entries].map(([sessionDirectory,entry])=>({sessionDirectory,pid:entry.session.pid,nativeSessionId:entry.session.sessionId,busy:entry.busy&&!entry.closing,retiring:Boolean(entry.closing),alive:entry.session.alive}));
    return {coreId:this.id,processCount:sessions.length,activeSessions:sessions.filter(item=>item.busy).length,idleSessions:sessions.filter(item=>!item.busy&&!item.retiring).length,retiringProcesses:sessions.filter(item=>item.retiring).length,maxProcesses:this.#maxProcesses,maxIdle:this.#maxIdle,idleTimeoutMs:this.#idleMs,sessions};
  }
  #exclusive<T>(action:()=>Promise<T>):Promise<T>{const result=this.#setup.then(action);this.#setup=result.catch(()=>{});return result;}
  #setActive(entry:Entry,active:boolean){entry.policy={...entry.policy,active};writeJson(entry.policyPath,entry.policy);}
  #retire(key:string,entry:Entry):Promise<void>{
    if(entry.closing)return entry.closing;
    entry.busy=true;let revokeError:unknown;
    try{entry.lease.revoke();this.#setActive(entry,false);}catch(error){revokeError=error;}
    // A missing/corrupt runtime directory must not leave a child or a reserved slot alive.
    return entry.closing=entry.session.close().then(()=>{if(revokeError)throw revokeError;}).finally(()=>{try{entry.lease.dispose();}finally{if(this.#entries.get(key)===entry)this.#entries.delete(key);}});
  }
  async #trim():Promise<void>{
    const idle=[...this.#entries].filter(([,entry])=>!entry.busy).sort((a,b)=>a[1].lastUsed-b[1].lastUsed);
    let count=idle.length;
    for(const [key,entry]of idle)if(!entry.session.alive||Date.now()-entry.lastUsed>=this.#idleMs||count>this.#maxIdle){await this.#retire(key,entry);count--;}
  }
  async #acquire(input:CoreRunInput):Promise<Entry>{
    if(this.#closed||input.signal?.aborted)throw new Error('Claude Code 执行已取消');
    const sessionDirectory=input.sessionDirectory;
    let entry=this.#entries.get(sessionDirectory);
    if(entry?.busy)throw new Error('Employee session is busy');
    assertPinnedClient(this.#command,input.clientRevision);
    const loaded=loadClaudeConnection(input.connection?.sourcePath??this.#source());
    if(input.connection&&loaded.summary.revision!==input.connection.revision)throw new Error('Claude 连接配置已变更，请重新发送任务；未自动切换服务或账号。');
    // An unselected level keeps the CLI default; the CLI would silently do the same for a value it does not know.
    if(input.reasoningEffort&&!claudeEfforts.includes(input.reasoningEffort))throw new Error(`Claude Code 不支持思考强度 ${input.reasoningEffort}`);
    if(process.platform==='win32'&&executionAccessMode(input.accessMode??'restricted')==='restricted')throw new Error('Windows 原生 Claude 暂不支持受限执行；请在 AI 引擎中明确选择完全访问后创建新任务。');
    const mode=executionAccessMode(input.accessMode??'restricted'),model=input.model??loaded.summary.model,effort=input.reasoningEffort??null;
    const roots=[...new Set([sessionDirectory,...(input.skillDirectories??[]),...(input.toolDirectories??[]),...(input.projectDirectories??[])].map(path=>realpathSync(path)))].sort();
    const mounted=mountedSkills(sessionDirectory);
    const skills=mounted.length?mounted:(input.skillDirectories??[]).map(path=>{try{return /^name:\s*([^\n]+)$/m.exec(readFileSync(join(path,'SKILL.md'),'utf8'))?.[1]?.trim().replace(/^['"]|['"]$/g,'')??'';}catch{return '';}}).filter(Boolean).sort();
    const links=mounted.map(name=>[name,realpathSync(join(sessionDirectory,'.agents','skills',name))]);
    const outputStyle=input.harness&&projectGeneralOutputStyle(sessionDirectory,input.harness);
    const config=JSON.stringify([loaded.summary.sourcePath,loaded.summary.revision,clientRevision(this.#command),model,effort,mode,input.evidenceOnly??false,Boolean(input.toolServer),input.allowedWorkbenchTools,roots,skills,links,input.writableDirectories??[],input.commandDirectories??[],input.pathEnvironment??{},input.harness?.digest??null]);
    if(entry&&(input.refreshSkills||!entry.session.alive||entry.session.sessionId!==input.nativeSessionId||entry.config!==config||Date.now()-entry.lastUsed>=this.#idleMs)){await this.#retire(sessionDirectory,entry);entry=undefined;}
    if(entry)entry.busy=true;
    await this.#trim();
    if(this.#closed||input.signal?.aborted){if(entry)entry.busy=false;throw new Error('Claude Code 执行已取消');}
    if(entry)return entry;
    if(this.#entries.size>=this.#maxProcesses){
      const oldest=[...this.#entries].filter(([,item])=>!item.busy).sort((a,b)=>a[1].lastUsed-b[1].lastUsed)[0];
      if(!oldest)throw new CorePreparationError('Claude Code pool is at capacity','capacity');
      await this.#retire(...oldest);
    }
    const sessionId=input.nativeSessionId??randomUUID();
    const key=createHash('sha256').update(sessionDirectory+'\0'+loaded.summary.revision).digest('hex');
    const configDirectory=join(this.#directory,key,'config'),processDirectory=join(this.#directory,key,'processes',randomUUID());
    mkdirSync(configDirectory,{recursive:true,mode:0o700});mkdirSync(processDirectory,{recursive:true,mode:0o700});
    const lease=new ToolLease(join(processDirectory,'bindings'));
    const policy:Policy={active:false,sessionId,mode,evidenceOnly:input.evidenceOnly,cwd:sessionDirectory,roots,denied:[loaded.summary.sourcePath,this.#directory],skills,writable:[...(input.writableDirectories??[])],sandbox:mode==='restricted',tools:input.toolServer?[...(input.allowedWorkbenchTools??workbenchTools.map(tool=>tool.name))]:[]};
    const policyPath=join(processDirectory,'policy.json'),settingsPath=join(processDirectory,'settings.json'),mcpPath=join(processDirectory,'mcp.json');
    writeJson(policyPath,policy);
    const hook=fileURLToPath(new URL('./tool-policy.mjs',import.meta.url));
    writeJson(settingsPath,{hooks:{PreToolUse:[{matcher:'.*',hooks:[{type:'command',command:policyHookCommand([process.execPath,hook,policyPath]),onFailure:'block'}]}]},permissions:{defaultMode:mode==='restricted'?'dontAsk':'bypassPermissions'},sandbox:mode==='restricted'?{enabled:true,failIfUnavailable:true,autoAllowBashIfSandboxed:true,allowUnsandboxedCommands:false,filesystem:{allowWrite:input.writableDirectories??[],denyWrite:[join(sessionDirectory,'AGENTS.md'),join(sessionDirectory,'CLAUDE.md'),join(sessionDirectory,'.agents'),join(sessionDirectory,'.claude'),...(input.skillDirectories??[]),...(input.toolDirectories??[])],denyRead:[loaded.summary.sourcePath,this.#directory]}}:{enabled:false},enabledPlugins:{},disableAllHooks:false,disableBundledSkills:true,disableClaudeAiConnectors:true,...(outputStyle?{outputStyle}:{})});
    writeJson(mcpPath,{mcpServers:input.toolServer?{workbench:{command:process.execPath,args:[fileURLToPath(new URL('../../core-sdk/src/mcp-server.mjs',import.meta.url))],env:{WORKBENCH_TOOL_BINDING:lease.path,...(input.allowedWorkbenchTools?{WORKBENCH_TOOL_ALLOWLIST:input.allowedWorkbenchTools.join(',')}:{})}}}:{}});
    const args=['--print','--input-format','stream-json','--output-format','stream-json','--verbose','--include-partial-messages','--setting-sources','project','--settings',settingsPath,'--strict-mcp-config','--mcp-config',mcpPath,'--permission-mode',mode==='restricted'?'dontAsk':'bypassPermissions','--disallowedTools','Task,Agent,TeamCreate,TeamDelete,SendMessage,AskUserQuestion'];
    if(input.evidenceOnly)args.push('--tools','');else if(mode==='restricted')args.push('--tools','Read,Glob,Grep,Skill,Bash,Write,Edit,TodoWrite,TaskCreate,TaskUpdate,TaskList,TaskGet');else args.push('--dangerously-skip-permissions');
    args.push(input.nativeSessionId?'--resume':'--session-id',sessionId);if(model)args.push('--model',model);if(effort)args.push('--effort',effort);
    const env={...baseEnvironment(),...loaded.environment,...input.pathEnvironment,...(input.commandDirectories?.length?{PATH:pluginCommandPath(input.commandDirectories)}:{}),CLAUDE_CONFIG_DIR:configDirectory,CLAUDE_CODE_TASK_LIST_ID:sessionId,CLAUDE_CODE_ENABLE_TODO_TOOLS:'1',ENABLE_TOOL_SEARCH:'false',
    // The CLI assumes 32000 output tokens for a model it does not know and only uses its 128000 ceiling when continuing a cut reply, which cannot repair a tool call cut mid-arguments. The ceiling never lowers a known model's own limit.
    CLAUDE_CODE_MAX_OUTPUT_TOKENS:'128000',DISABLE_AUTOUPDATER:'1',DISABLE_UPDATES:'1',PYTHONDONTWRITEBYTECODE:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',...(outputStyle?{CLAUDE_CODE_SIMPLE_SYSTEM_PROMPT:'0'}:{})};
    const session=new ClaudeCodeSession(this.#command,args,sessionDirectory,env,{sessionId,model,provider:loaded.summary.provider,outputStyle,tools:Boolean(input.toolServer),secrets:loaded.secrets,taskDirectory:join(configDirectory,'tasks',sessionId),onUnavailable:()=>{void this.#exclusive(async()=>{const cached=this.#entries.get(sessionDirectory);if(cached?.session===session&&!cached.busy)await this.#retire(sessionDirectory,cached);}).catch(()=>{});}});
    entry={session,lease,config,policy,policyPath,busy:true,lastUsed:Date.now()};this.#entries.set(sessionDirectory,entry);return entry;
  }
  async run(input:CoreRunInput):Promise<CoreRunResult>{
    input={...input,sessionDirectory:realpathSync(input.sessionDirectory)};
    const entry=await this.#exclusive(()=>this.#acquire(input)).catch(error=>{throw preparationError(error);});
    let ended=false,completed=false;
    const end=()=>{if(ended)return;ended=true;try{entry.lease.revoke();this.#setActive(entry,false);}finally{input.onTurnEnd?.();}};
    try{
      if(this.#closed||input.signal?.aborted)throw new Error('Claude Code 执行已取消');
      this.#setActive(entry,true);if(input.toolServer)entry.lease.activate(input.toolServer);
      const output=await entry.session.run({...input,onTurnEnd:end});completed=output.status==='completed';return output;
    }finally{
      try{end();}finally{await this.#exclusive(async()=>{if(!completed||!entry.session.alive||this.#closed)await this.#retire(input.sessionDirectory,entry);else{entry.busy=false;entry.lastUsed=Date.now();await this.#trim();}});}
    }
  }
  async forgetSessions({sessionRoots}:{sessionRoots:readonly string[]}):Promise<void>{
    await this.#exclusive(async()=>{
      const owned=[...this.#entries].filter(([key])=>sessionRoots.some(root=>key===root||key.startsWith(root+sep)));
      if(owned.some(([,entry])=>entry.busy&&!entry.closing))throw new Error('Claude Code session is still running');
      await Promise.all(owned.map(([key,entry])=>this.#retire(key,entry)));
    });
  }
  async close():Promise<void>{
    this.#closed=true;clearInterval(this.#reaper);
    await this.#exclusive(async()=>{await Promise.all([...this.#entries].map(([key,entry])=>this.#retire(key,entry)));});
  }
}
