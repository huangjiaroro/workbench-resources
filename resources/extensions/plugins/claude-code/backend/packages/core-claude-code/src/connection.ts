import {readFileSync,statSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import type {CoreModel} from '../../core-sdk/src/types.ts';

const connectionKeys=['ANTHROPIC_BASE_URL','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_API_KEY','ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL','ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'API_TIMEOUT_MS','CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] as const;
export const defaultClaudeSettingsPath=()=>join(process.env.CLAUDE_CONFIG_DIR??join(homedir(),'.claude'),'settings.json');
/** The CLI's session-wide --effort values; it ignores anything else and silently keeps its default. */
export const claudeEfforts:readonly string[]=['low','medium','high','xhigh','max'];
export type ClaudeConnectionSummary={sourcePath:string;revision:string;configured:boolean;provider:string;model:string|null;models:CoreModel[]};
export function loadClaudeConnection(path=defaultClaudeSettingsPath()):{summary:ClaudeConnectionSummary;environment:Record<string,string>;secrets:string[]}{
  if(!isAbsolute(path))throw new Error('Claude 配置来源必须是绝对路径');
  let sourcePath:string,source:string,identity:string;
  const identify=(path:string)=>{const stat=statSync(path,{bigint:true});if(!stat.isFile()||stat.size>1_000_000n)throw new Error();return [path,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('\0');};
  try{sourcePath=realpathSync(path);identity=identify(sourcePath);source=readFileSync(sourcePath,'utf8');if(identity!==identify(sourcePath))throw new Error();}
  catch{throw new Error('无法读取 Claude 连接配置，请选择已有 settings.json');}
  let settings:Record<string,unknown>;
  try{settings=JSON.parse(source);}catch{throw new Error('Claude 连接配置不是有效 JSON');}
  if(!settings||typeof settings!=='object'||Array.isArray(settings))throw new Error('Claude 连接配置无效');
  const env=settings.env as Record<string,unknown>|undefined;
  if(env&&(!env||typeof env!=='object'||Array.isArray(env)))throw new Error('Claude 连接环境配置无效');
  const environment:Record<string,string>={};
  for(const key of connectionKeys){const value=env?.[key];if(value!==undefined){if(typeof value!=='string'||value.includes('\0')||value.length>10000)throw new Error('Claude 连接参数无效');environment[key]=value;}}
  if(!environment.ANTHROPIC_AUTH_TOKEN&&!environment.ANTHROPIC_API_KEY){
    if(settings.apiKeyHelper)throw new Error('当前接入支持配置中的直接 Token，尚不执行 apiKeyHelper');
    throw new Error('Claude 配置中未设置外部 Token，请配置 ANTHROPIC_AUTH_TOKEN 或 ANTHROPIC_API_KEY');
  }
  if(environment.ANTHROPIC_AUTH_TOKEN&&environment.ANTHROPIC_API_KEY&&environment.ANTHROPIC_AUTH_TOKEN!==environment.ANTHROPIC_API_KEY)throw new Error('Claude 配置存在不同的 Token 和 API Key，请明确保留一个认证来源');
  if(!environment.ANTHROPIC_BASE_URL)throw new Error('Claude 外部 Token 配置缺少 ANTHROPIC_BASE_URL，不会自动切换服务');
  let provider='自定义服务';
  try{const url=new URL(environment.ANTHROPIC_BASE_URL);if(!['http:','https:'].includes(url.protocol))throw new Error();if(['api.minimax.io','api.minimaxi.com','api.minimax.chat','api.minimaxi.chat'].includes(url.hostname))provider='MiniMax';}
  catch{throw new Error('Claude 服务地址无效');}
  const model=environment.ANTHROPIC_MODEL??(typeof settings.model==='string'?settings.model:null);
  const ids=[...new Set([model,...['SONNET','OPUS','HAIKU'].map(role=>environment[`ANTHROPIC_DEFAULT_${role}_MODEL`])].filter((id):id is string=>!!id))];
  const credentials=[environment.ANTHROPIC_AUTH_TOKEN,environment.ANTHROPIC_API_KEY].filter((value):value is string=>!!value);
  if(ids.some(id=>!/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,199}$/.test(id)||credentials.some(secret=>id.includes(secret))))throw new Error('Claude 模型标识无效');
  // Revision detects changes without persisting credential bytes or a digest of them.
  const revision=createHash('sha256').update(identity).digest('hex');
  // Effort is a CLI session option, not per-model metadata; a model that rejects a level fails its turn with the API error.
  const models=ids.map(id=>({id,displayName:id,isDefault:id===model,defaultReasoningEffort:null,supportedReasoningEfforts:claudeEfforts.map(reasoningEffort=>({reasoningEffort,description:''})),effortSource:'protocol' as const}));
  return {summary:{sourcePath,revision,configured:true,provider,model,models},environment,secrets:[environment.ANTHROPIC_AUTH_TOKEN,environment.ANTHROPIC_API_KEY,environment.ANTHROPIC_BASE_URL].filter((value):value is string=>!!value)};
}
export function claudeConnectionSummary(path=defaultClaudeSettingsPath()):ClaudeConnectionSummary{return loadClaudeConnection(path).summary;}
export function redactClaudeValue(value:unknown,secrets:readonly string[]):unknown{
  if(typeof value==='string'){let text=value;for(const secret of secrets)if(secret)text=text.split(secret).join('[redacted]');return text.replace(/Bearer\s+\S+|\bsk-[A-Za-z0-9_-]{8,}/gi,'[redacted]');}
  if(Array.isArray(value))return value.map(item=>redactClaudeValue(item,secrets));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,/token|authorization|api.?key|credential|secret/i.test(key)?'[redacted]':redactClaudeValue(item,secrets)]));
  return value;
}
