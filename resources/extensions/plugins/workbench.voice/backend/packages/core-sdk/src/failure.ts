import type {CoreFailure} from './types.ts';

/** Preparation failed before a native input was submitted; adapters decide whether to reuse history. */
export class CorePreparationError extends Error {
  readonly code='workbench.core.preparation';
  readonly failure:CoreFailure;
  constructor(message:string,kind:CoreFailure['kind']='execution',resumeSession=true){super(message);this.name='CorePreparationError';this.failure={kind,resumeSession};}
}

/** Engine packages can carry their own SDK module; error authority crosses the provider ABI by value. */
export function isCorePreparationError(error:unknown):error is CorePreparationError {
  const value=error as CorePreparationError|undefined;
  return error instanceof Error&&value?.code==='workbench.core.preparation'&&
    !!value.failure&&['execution','quota','authentication','capacity','rate_limit','unavailable','session_unavailable'].includes(value.failure.kind)&&typeof value.failure.resumeSession==='boolean';
}

/** Identifies a transport failure; adapters decide whether an input could have been submitted. */
export class CoreTransportError extends Error {}

/** Normalize confirmed provider failures, never an unknown turn outcome or arbitrary tool error. */
export function classifyCoreFailure(error:unknown,resumeSession:boolean):CoreFailure|undefined {
  const record=error&&typeof error==='object'?error as Record<string,unknown>:{};
  const info=record.codexErrorInfo;
  const code=String(record.code??record.type??(typeof info==='string'?info:'' )).toLowerCase();
  const status=Number(record.status??record.statusCode??record.httpStatusCode);
  const message=typeof error==='string'?error:typeof record.message==='string'?record.message:'';
  if(/insufficient_quota|usage_?limit|quota_exceeded|billing/.test(code)||
    /insufficient quota|credit balance|usage limit|quota exceeded|exceeded your (?:current )?quota/i.test(message))return {kind:'quota',resumeSession};
  if([401,403].includes(status)||/authentication|invalid_api_key|unauthorized/.test(code))return {kind:'authentication',resumeSession};
  if([400,404].includes(status)||/invalid_request/.test(code))return;
  if(['overloaded_error','model_capacity_exceeded','resource_exhausted'].includes(code)||
    /selected model is at capacity|model is (?:currently )?overloaded|overloaded_error/i.test(message))return {kind:'capacity',resumeSession};
  if(status===429||['rate_limit_error','rate_limit_exceeded','ratelimitexceeded'].includes(code)||
    /\brate_limit_error\b|\brate limit (?:exceeded|reached)\b/i.test(message))return {kind:'rate_limit',resumeSession};
  if([502,503,504].includes(status)||['service_unavailable','server_overloaded'].includes(code)||
    /\bservice (?:is temporarily )?unavailable\b/i.test(message))return {kind:'unavailable',resumeSession};
}

/** Only call before the adapter submits model input, never to classify an interrupted turn. */
export function preparationError(error:unknown):CorePreparationError {
  if(isCorePreparationError(error))return error;
  const code=String((error as {code?:unknown}|null)?.code??'').toUpperCase();
  const failure=error instanceof CoreTransportError||['ECONNREFUSED','ECONNRESET','EPIPE','ETIMEDOUT','ENOTFOUND','EAI_AGAIN'].includes(code)
    ? {kind:'unavailable' as const,resumeSession:true}:classifyCoreFailure(error,true);
  return new CorePreparationError(error instanceof Error?error.message:String(error),failure?.kind);
}

/** Called only on an explicit engine response to resuming the exact session. */
export function isMissingNativeSession(error:unknown):boolean {
  const record=error&&typeof error==='object'?error as Record<string,unknown>:{};
  const code=String(record.code??record.type??'').toLowerCase();
  const message=typeof error==='string'?error:typeof record.message==='string'?record.message:'';
  return /^(?:thread|session|conversation)_(?:not_found|corrupt|unrecoverable)$/.test(code)||
    /^(?:no rollout found for thread id\b|(?:thread|session|conversation) (?:not found\b|[^\n]+ (?:was not found|does not exist)\b)|no conversation found with session id\b)/i.test(message)||
    /blocked by content safety filters|prohibited use policy/i.test(message);
}

/** Only bounded, temporary failures retry automatically; quota/authentication wait for intervention. */
export function automaticCoreRetry(failure:CoreFailure):boolean {
  return ['capacity','rate_limit','unavailable','session_unavailable'].includes(failure.kind);
}
