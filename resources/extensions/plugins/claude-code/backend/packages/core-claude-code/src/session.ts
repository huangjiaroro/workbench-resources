import {classifyCoreFailure,CorePreparationError,isMissingNativeSession} from '../../core-sdk/src/failure.ts';
import type {ChildProcessWithoutNullStreams} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {terminateOwnedProcess,spawnOwned} from '../../core-sdk/src/owned-process.ts';
import type {CoreRunInput,CoreRunResult} from '../../core-sdk/src/types.ts';
import {redactClaudeValue} from './connection.ts';
import {ClaudePlan, isPlanTool} from './plan.ts';
import {contextWindow, tokenCount} from '../../core-sdk/src/token-usage.ts';

type Message={text:string;phase:'thinking'|'commentary'|'final_answer'|null;status:'streaming'|'completed'};
type Tool={name:string;args?:unknown;signature?:string;finished?:boolean;lastPartialAt?:number};
type Block={id:string;kind:string;json:string};
type Turn={input:CoreRunInput;resolve:(result:CoreRunResult)=>void;id:string;sent:boolean;accepted?:boolean;messages:Map<string,Message>;rawMessages:Map<string,string>;tools:Map<string,Tool>;blocks:Map<number,Block>;currentId:string;segment:number;cleanup:()=>void;syntheticStream?:boolean;apiError?:{text:string;code?:string}};
type Options={sessionId:string;model:string|null;provider:string;outputStyle?:string;tools:boolean;secrets:readonly string[];taskDirectory?:string;onUnavailable:()=>void};
const normalModel=(model:string)=>model.replace(/\[1m\]$/i,'').toLowerCase();
const sameModel=(a:string,b:string)=>normalModel(a)===normalModel(b);
const isMiniMaxPlanLimit=(text:string)=>/Token Plan\s*用量上限|Token Plan (?:usage )?limit (?:reached|exceeded)/i.test(text);

const MAX_PROTOCOL_RECORD_BYTES=5_000_000;

/** stdin remains open between Runs; only a terminal result releases turn authority. */
export class ClaudeCodeSession{
  readonly #child:ChildProcessWithoutNullStreams;readonly #closed:Promise<void>;readonly #options:Options;
  readonly #secrets:Set<string>;
  readonly #plan: ClaudePlan;
  #turn?:Turn;#pending='';#stderr='';#dead=false;#closing=false;#exited=false;#initialized=false;
  #error='';#killTimer?:ReturnType<typeof setTimeout>;
  #contextRequest?:{id:string;finish:(value?:{totalTokens?:unknown;maxTokens?:unknown})=>void};
  #styleRequest?:{id:string;finish:(message?:string)=>void};
  #styleVerified=false;
  constructor(command:string,args:string[],cwd:string,env:NodeJS.ProcessEnv,options:Options){
    this.#options=options;this.#secrets=new Set(options.secrets);
    this.#plan = new ClaudePlan(options.taskDirectory);
    this.#child=spawnOwned(command,args,{cwd,env,stdio:['pipe','pipe','pipe']});
    this.#closed=new Promise(resolve=>this.#child.once('close',()=>{this.#exited=true;resolve();}));
    this.#child.stdin.on('error',()=>this.#fail('Claude Code 输入通道已关闭'));
    this.#child.stdout.setEncoding('utf8');
    this.#child.stdout.on('data',(chunk:string)=>{
      if(this.#dead)return;
      this.#pending+=chunk;
      let end:number;
      while((end=this.#pending.indexOf('\n'))>=0){
        const line=this.#pending.slice(0,end);this.#pending=this.#pending.slice(end+1);
        this.#receive(line);
        if(this.#dead)return;
      }
      if(Buffer.byteLength(this.#pending)>MAX_PROTOCOL_RECORD_BYTES)this.#fail('Claude Code 协议记录超过限制');
    });
    this.#child.stdout.on('error',()=>this.#fail('Claude Code 输出通道已关闭'));
    this.#child.stdout.on('end',()=>{if(this.#pending.trim())this.#receive(this.#pending);this.#pending='';this.#fail('Claude Code 输出通道在回合终态前关闭');});
    this.#child.stderr.on('data',chunk=>{this.#stderr=this.#text((this.#stderr+String(chunk)).slice(-4000));});
    this.#child.once('error',()=>this.#fail('Claude Code 客户端启动失败'));
    this.#child.once('close',()=>{this.#fail(this.#error||'Claude Code 回合终态未确认，已保留输出且未自动重发。');if(this.#killTimer)clearTimeout(this.#killTimer);});
  }
  get sessionId(){return this.#options.sessionId;}
  get pid(){return this.#child.pid??null;}
  get alive(){return !this.#dead&&!this.#closing;}
  #safe(value:unknown){return redactClaudeValue(value,[...this.#secrets]);}
  #text(value:unknown){return String(this.#safe(value));}
  #streamText(value:string){
    let text=this.#text(value);
    // A credential may straddle deltas. Hide a known unfinished suffix until more arrives.
    for(const secret of this.#secrets)for(let length=Math.min(secret.length-1,text.length);length>=4;length--)if(text.endsWith(secret.slice(0,length))){text=text.slice(0,-length)+'[redacted]';break;}
    return text;
  }
  #fullText(turn:Turn){return [...turn.messages.values()].filter(item=>item.phase!=='thinking').map(item=>item.text).join('\n\n');}
  #emitMessage(turn:Turn,id:string,value:string,phase:Message['phase'],status:Message['status']){
    const thinking=phase==='thinking';
    turn.rawMessages.set(id,thinking?value.slice(0,100_000):value);
    const text=this.#streamText(value);
    const item={text:thinking?text.slice(0,100_000):text,phase,status};turn.messages.set(id,item);
    turn.input.onEvent?.({type:'message',itemId:id,...item});
  }
  #completeText(turn:Turn,phase:'commentary'|null=null){
    const message=turn.messages.get(turn.currentId);if(message)this.#emitMessage(turn,turn.currentId,turn.rawMessages.get(turn.currentId)??message.text,phase,'completed');
  }
  #emitTool(turn:Turn,id:string,name:string,detail:{args?:unknown;result?:unknown;errorText?:string;durationMs?:number}={},status:'running'|'succeeded'|'failed'='running'){
    const previous=turn.tools.get(id);if(previous?.finished)return;
    const tool=previous??{name};turn.tools.set(id,tool);
    if (detail.args !== undefined && typeof detail.args !== 'string') tool.args = this.#safe(detail.args);
    // The gateway persists Workbench MCP calls once, including their real receipts.
    if(turn.input.toolServer&&name.startsWith('mcp__workbench__')){tool.finished=status!=='running';return;}
    if(status==='running'&&typeof detail.args==='string'){const now=Date.now();if(tool.lastPartialAt!==undefined&&now-tool.lastPartialAt<100)return;tool.lastPartialAt=now;}
    const event={type:'tool' as const,itemId:id,name,status,...(detail.args===undefined?{}:{args:typeof detail.args==='string'?this.#streamText(detail.args):this.#safe(detail.args)}),...(detail.result===undefined?{}:{result:this.#safe(detail.result)}),...(detail.errorText?{errorText:this.#text(detail.errorText)}:{}),...(detail.durationMs===undefined?{}:{durationMs:detail.durationMs})};
    const signature=JSON.stringify(event);if(signature===tool.signature)return;
    tool.signature=signature;tool.finished=status!=='running';turn.input.onEvent?.(event);
  }
  #receive(line:string){
    if(Buffer.byteLength(line)>MAX_PROTOCOL_RECORD_BYTES){this.#fail('Claude Code 协议记录超过限制');return;}
    try{this.#consume(line);}catch{this.#fail('Claude Code 协议记录处理失败');}
  }
  #consume(line:string){
    if(!line.trim()||this.#dead)return;
    let event:any;try{event=JSON.parse(line);}catch{this.#fail('Claude Code 输出了无效协议记录');return;}
    if(!event||typeof event!=='object'||Array.isArray(event)||typeof event.type!=='string'){this.#fail('Claude Code 输出了无效协议记录');return;}
    if(event.session_id&&event.session_id!==this.sessionId){this.#fail('Claude Code 返回了不匹配的员工会话');return;}
    if(event.type==='control_response'){
      const style=this.#styleRequest;
      if(style&&event.response?.request_id===style.id){
        const result=event.response.response;
        const valid=event.response.subtype==='success'&&result?.output_style===this.#options.outputStyle&&
          Array.isArray(result.available_output_styles)&&result.available_output_styles.includes(this.#options.outputStyle);
        style.finish(valid?undefined:'Claude Code 未发现并选中 Workbench General Output Style');
        return;
      }
      const request=this.#contextRequest;
      if(request&&event.response?.request_id===request.id)
        request.finish(event.response.subtype==='success'?event.response.response:undefined);
      return;
    }
    const turn=this.#turn;
    if(event.type==='system'&&event.subtype==='init'){
      if(this.#options.model&&typeof event.model==='string'&&!sameModel(event.model,this.#options.model)){this.#fail('Claude Code 实际模型与明确选择不一致；未自动切换。');return;}
      if(this.#options.outputStyle&&event.output_style!==this.#options.outputStyle){this.#fail('Claude Code 会话的 Output Style 与任务快照不一致');return;}
      if(this.#options.tools&&(!Array.isArray(event.mcp_servers)||!event.mcp_servers.some((server:any)=>server.name==='workbench'&&server.status==='connected'))){this.#fail('Claude Code Workbench MCP 未连接');return;}
      this.#initialized=true;if(turn){turn.input.onEvent?.({type:'session',nativeSessionId:this.sessionId,nativeTurnId:turn.id});turn.input.onEvent?.({type:'progress',phase:'generating'});}return;
    }
    if(!turn){if(['assistant','user','stream_event','result','tool_progress'].includes(event.type))this.#fail('Claude Code 在空闲时输出了回合事件，已回收进程');return;}
    if(turn.sent&&!turn.accepted&&['assistant','user','stream_event','result','tool_progress'].includes(event.type)){turn.accepted=true;turn.input.onInputAccepted?.(this.sessionId);}
    if(event.type==='stream_event'){
      const stream=event.event??{};
      if(stream.type==='message_start'){
        turn.syntheticStream=stream.message?.model==='<synthetic>';
        if(turn.syntheticStream)return;
        if(!this.#matchesResponseModel(stream.message?.model)){this.#fail('Claude 服务返回的模型与明确选择不一致；未自动切换。');return;}
        this.#completeText(turn,'commentary');turn.currentId=stream.message?.id??`${turn.id}:message:${turn.segment++}`;turn.blocks.clear();turn.input.onEvent?.({type:'progress',phase:'generating'});
      }
      if(turn.syntheticStream)return;
      if(stream.type==='content_block_start'){
        const block=stream.content_block??{},id=block.type==='thinking'?`${turn.currentId}:thinking:${stream.index}`:block.id??turn.currentId;
        turn.blocks.set(stream.index,{id,kind:block.type,json:''});
        if(block.type==='tool_use'){this.#completeText(turn,'commentary');this.#emitTool(turn,block.id,block.name,{args:block.input??{}});}
        if(block.type==='text'&&block.text)this.#emitMessage(turn,turn.currentId,(turn.rawMessages.get(turn.currentId)??'')+block.text,null,'streaming');
        if(block.type==='thinking'&&block.thinking)this.#emitMessage(turn,id,block.thinking,'thinking','streaming');
      }
      if(stream.type==='content_block_delta'){
        const block=turn.blocks.get(stream.index);
        if(stream.delta?.type==='text_delta'){turn.currentId||=`${turn.id}:message:${turn.segment++}`;this.#emitMessage(turn,turn.currentId,(turn.rawMessages.get(turn.currentId)??'')+stream.delta.text,null,'streaming');}
        if(stream.delta?.type==='thinking_delta'&&block?.kind==='thinking')this.#emitMessage(turn,block.id,(turn.rawMessages.get(block.id)??'')+stream.delta.thinking,'thinking','streaming');
        // Streamed fragments only preview a call; the CLI's assistant message and tool_result own its arguments and outcome.
        if(stream.delta?.type==='input_json_delta'&&block){block.json+=stream.delta.partial_json??'';const tool=turn.tools.get(block.id);if(tool)this.#emitTool(turn,block.id,tool.name,{args:block.json});}
      }
      if(stream.type==='content_block_stop'){
        const block=turn.blocks.get(stream.index);
        if(block?.kind==='thinking'){const message=turn.messages.get(block.id);if(message)this.#emitMessage(turn,block.id,turn.rawMessages.get(block.id)??message.text,'thinking','completed');}
      }
      if(stream.type==='message_stop')this.#completeText(turn,[...turn.blocks.values()].some(block=>block.kind==='tool_use')?'commentary':null);
      return;
    }
    if(event.type==='assistant'){
      if(event.message?.model==='<synthetic>'){
        // Claude's local API error message has no served model. The terminal result still owns the outcome.
        const content=event.message.content??[];
        const text=this.#text(content.filter((block:any)=>block.type==='text').map((block:any)=>block.text??'').join('\n'));
        if(event.isApiErrorMessage===true||typeof event.error==='string'||isMiniMaxPlanLimit(text))
          turn.apiError={text,code:typeof event.error==='string'?event.error:undefined};
        return;
      }
      if(!this.#matchesResponseModel(event.message?.model)){this.#fail('Claude 服务返回的模型与明确选择不一致；未自动切换。');return;}
      const id=event.message?.id??(turn.currentId||`${turn.id}:message:${turn.segment++}`),content=event.message?.content??[];
      turn.currentId=id;
      const body=content.filter((block:any)=>block.type==='text').map((block:any)=>block.text??'').join('\n');
      for(const [index,block]of content.entries())if(block.type==='thinking'&&typeof block.thinking==='string')this.#emitMessage(turn,`${id}:thinking:${index}`,block.thinking,'thinking','completed');
      if(body)this.#emitMessage(turn,id,body,content.some((block:any)=>block.type==='tool_use')?'commentary':null,'completed');
      for(const block of content)if(block.type==='tool_use')this.#emitTool(turn,block.id,block.name,{args:block.input});return;
    }
    if(event.type==='user')for(const block of event.message?.content??[]){
      if(block.type!=='tool_result')continue;
      const tool=turn.tools.get(block.tool_use_id);
      if(!tool || tool.finished)continue;
      this.#emitTool(turn,block.tool_use_id,tool.name,{result:block.content,...(block.is_error?{errorText:typeof block.content==='string'?block.content:JSON.stringify(block.content)}:{})},block.is_error?'failed':'succeeded');
      if (!block.is_error && isPlanTool(tool.name)) {
        try {
          const plan = this.#plan.record(tool.name, tool.args, this.#safe(event.tool_use_result ?? block.content));
          if (plan) turn.input.onEvent?.({type:'plan', plan});
        } catch {
          turn.input.onEvent?.({type:'warning', message:'Claude 返回的执行计划格式无效，已保留其他执行记录。', willRetry:false});
        }
      }
    }
    if(event.type==='tool_progress'&&typeof event.tool_use_id==='string'){
      const tool=turn.tools.get(event.tool_use_id);if(tool&&typeof event.elapsed_time_seconds==='number'&&Number.isFinite(event.elapsed_time_seconds)&&event.elapsed_time_seconds>=0)this.#emitTool(turn,event.tool_use_id,tool.name,{durationMs:event.elapsed_time_seconds*1000});
    }
    if(event.type==='result'){
      const body=typeof event.result==='string'?this.#text(event.result):this.#fullText(turn);
      const success=event.subtype==='success'&&!event.is_error;
      // Result usage is per input in streaming mode. modelUsage includes cumulative session usage.
      const freshInput=tokenCount(event.usage?.input_tokens),output=tokenCount(event.usage?.output_tokens);
      const cacheRead=tokenCount(event.usage?.cache_read_input_tokens),cacheWrite=tokenCount(event.usage?.cache_creation_input_tokens);
      if(freshInput!==undefined&&output!==undefined){
        const input=freshInput+(cacheRead??0)+(cacheWrite??0);
        const total=tokenCount(input+output);
        if(total!==undefined&&(total>0||success))
          turn.input.onEvent?.({type:'usage',usage:{tokens:{total,input,output,cacheRead,cacheWrite,mainAgentOnly:true}}});
      }
      const last=turn.messages.get(turn.currentId),finalId=last?.phase===null?turn.currentId:`${turn.id}:final`;
      if(body)this.#emitMessage(turn,finalId,body,success?'final_answer':'commentary','completed');
      const result:CoreRunResult={nativeSessionId:this.sessionId,nativeTurnId:turn.id,status:success?'completed':'failed',text:body};
      if(success){this.#finish(result,!!event.usage);return;}
      const errors=this.#text(Array.isArray(event.errors)?event.errors.join('\n'):event.result??'');
      const planLimit=[turn.apiError?.text,errors,event.error?.message].find(value=>typeof value==='string'&&isMiniMaxPlanLimit(value));
      const quota=!!planLimit||String(event.error?.code??event.error_code)==='2056';
      const errorText=this.#text(planLimit||(quota?'MiniMax Token Plan 用量已达上限（2056）。':errors||turn.apiError?.text||this.#stderr||'Claude Code 执行失败'));
      const errorInfo=event.error??{code:event.error_code??turn.apiError?.code,message:errorText};
      const failure=quota
        ? {kind:'quota' as const,resumeSession:true}
        : turn.input.nativeSessionId&&isMissingNativeSession(errorInfo)
        ? {kind:'session_unavailable' as const,resumeSession:false}
        : classifyCoreFailure(errorInfo,true)??{kind:'execution' as const,resumeSession:true};
      this.#finish({...result,errorText,failure});
    }
  }
  #matchesResponseModel(received:unknown):boolean{
    const requested=this.#options.model;
    if(!requested||typeof received!=='string'||sameModel(received,requested))return true;
    // MiniMax returns this canonical ID for the verified Preview request.
    return this.#options.provider==='MiniMax'&&normalModel(requested)==='minimax-m3.1-flash-preview'&&
      normalModel(received)==='minimax-m3.1-flash';
  }
  #finish(result:CoreRunResult,readContext=false){
    const turn=this.#turn;if(!turn)return;this.#turn=undefined;turn.cleanup();
    try{turn.input.onTurnEnd?.();}catch{this.#stop();result={...result,status:'failed',failure:undefined,errorText:'Claude Code 回合授权撤销失败，已回收进程'};}
    if(!readContext||!turn.input.onEvent||result.status!=='completed'||!this.alive){turn.resolve(result);return;}
    const id=randomUUID();
    const timer=setTimeout(()=>this.#contextRequest?.finish(),1000);
    this.#contextRequest={id,finish:value=>{
      clearTimeout(timer);this.#contextRequest=undefined;
      const context=contextWindow(value?.totalTokens,value?.maxTokens,true);
      try{if(context)turn.input.onEvent?.({type:'usage',usage:{context}});}finally{turn.resolve(result);}
    }};
    // Summary uses the latest response and local counts without token-count API requests.
    this.#child.stdin.write(JSON.stringify({type:'control_request',request_id:id,request:{subtype:'get_context_usage',detail:'summary'}})+'\n');
  }
  #fail(reason:string){
    if(!this.#dead){this.#dead=true;this.#error=reason;this.#options.onUnavailable();}
    this.#styleRequest?.finish(reason);
    this.#contextRequest?.finish();
    const turn=this.#turn;if(turn)this.#finish({nativeSessionId:this.sessionId,nativeTurnId:turn.id,status:turn.sent?'outcome_unknown':'failed',text:this.#fullText(turn),errorText:[turn.apiError?.text,reason].filter(Boolean).join('\n')});
    this.#stop();
  }
  #kill(signal:NodeJS.Signals){if(!this.#child.pid||this.#exited)return;try{terminateOwnedProcess(this.#child,signal);}catch{}}
  #stop(signal:NodeJS.Signals='SIGTERM'){
    if(this.#closing||this.#exited)return;this.#closing=true;this.#kill(signal);
    this.#killTimer=setTimeout(()=>this.#kill('SIGKILL'),1500);this.#killTimer.unref();
  }
  #verifyOutputStyle(signal?:AbortSignal):Promise<void>{
    const id=randomUUID();
    return new Promise((resolve,reject)=>{
      const abort=()=>this.#styleRequest?.finish('Claude Code 通用模式初始化已取消');
      const timer=setTimeout(()=>this.#styleRequest?.finish('Claude Code 通用模式初始化超时'),30_000);
      this.#styleRequest={id,finish:message=>{
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        this.#styleRequest=undefined;
        if(message){reject(new CorePreparationError(message));return;}
        this.#styleVerified=true;
        resolve();
      }};
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted){abort();return;}
      this.#child.stdin.write(JSON.stringify({type:'control_request',request_id:id,request:{subtype:'initialize'}})+'\n');
    });
  }
  async run(input:CoreRunInput):Promise<CoreRunResult>{
    if(!this.alive||this.#turn)throw new Error('Claude Code process is unavailable or busy');
    if(input.toolServer)this.#secrets.add(input.toolServer.token);
    this.#stderr='';input.onEvent?.({type:'progress',phase:this.#initialized?'preparing':'initializing'});
    if(this.#options.outputStyle&&!this.#styleVerified)await this.#verifyOutputStyle(input.signal);
    if(!this.alive)throw new CorePreparationError(this.#error||'Claude Code 在发送前已关闭');
    return new Promise(resolve=>{
      const abort=()=>{const turn=this.#turn;if(!turn)return;this.#stop('SIGINT');this.#finish({nativeSessionId:this.sessionId,nativeTurnId:turn.id,status:'interrupted',text:this.#fullText(turn),errorText:'执行已停止'});};
      const turn:Turn={input,resolve,id:randomUUID(),sent:false,messages:new Map(),rawMessages:new Map(),tools:new Map(),blocks:new Map(),currentId:'',segment:0,cleanup:()=>input.signal?.removeEventListener('abort',abort)};
      this.#turn=turn;input.signal?.addEventListener('abort',abort,{once:true});
      if(input.signal?.aborted){abort();return;}
      if(this.#initialized)input.onEvent?.({type:'session',nativeSessionId:this.sessionId,nativeTurnId:turn.id});
      turn.sent=this.#child.pid!==undefined;this.#child.stdin.write(JSON.stringify({type:'user',message:{role:'user',content:input.prompt},uuid:turn.id})+'\n');
    });
  }
  async close():Promise<void>{
    this.#styleRequest?.finish('Claude Code 已关闭');
    if(this.#turn){const turn=this.#turn;this.#finish({nativeSessionId:this.sessionId,nativeTurnId:turn.id,status:'interrupted',text:this.#fullText(turn),errorText:'Claude Code 执行已停止'});}
    this.#contextRequest?.finish();
    this.#child.stdin.end();this.#stop();await this.#closed;
  }
}
