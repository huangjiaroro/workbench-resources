import {VoiceInputService} from './service.ts';
export function activate(ctx){
 const conversations=ctx.use('host.conversations.core'),engines=ctx.use('host.engines.core');
 const service=new VoiceInputService(conversations,ctx.dataRoot(),()=>engines.command('codex'),undefined,()=>engines.get('codex')?.voice,engines.runtimeRoot());
 ctx.onDispose(()=>service.close());service.recoverInterrupted();
 ctx.beforeDeactivate(()=>service.assertCanDeactivate());
 ctx.beforeConversationDelete(id=>service.forgetConversation(id));
 function caller(context){if(!context.actor||!context.conversationId)throw Error('需要已认证的对话上下文');return context.actor;}
 function scoped(input,context){const actor=caller(context);service.assertConversation(actor,input.id,context.conversationId);return actor;}
 ctx.provide('workbench.voice.user',{
  status:(_input,context)=>{caller(context);return service.status();},
  create:(input,context)=>{const actor=caller(context);if(input.conversationId!==context.conversationId)throw Error('语音连接不属于当前对话');return service.create(actor,input);},
  ready:(input,context)=>service.ready(scoped(input,context),input.id),
  read:(input,context)=>{scoped(input,context);return service.read(caller(context),input.id);},
  utterance:(input,context)=>{const actor=scoped(input,context);const {id,...utterance}=input;return service.utterance(actor,id,utterance);},
  stop:(input,context)=>service.stop(scoped(input,context),input.id,input.cancel===true)
 });
}
