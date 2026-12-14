import {submitOnce,status} from './receipts.mjs';
import {randomUUID} from 'node:crypto';
import {runWorkflow} from './engine.mjs';
export function activate(ctx){
 function config(call){const c=call.useConnection(),url=new URL(c.endpoint);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('工作区连接无效');return {endpoint:url.href,apiKey:c.apiKey};}
 ctx.provide('comfyui.managed',{
  comfy_queue:async(input,call)=>{if(!input||Object.keys(input).length)throw Error('无效查询');const c=config(call);
   const r=await fetch(new URL('prompt',c.endpoint.replace(/\/?$/,'/')),{headers:c.apiKey?{Authorization:'Bearer '+c.apiKey}:{},redirect:'error',signal:AbortSignal.any([call.signal,AbortSignal.timeout(15000)])});
   if(!r.ok)throw Error('队列不可用');const n=(await r.json()).exec_info?.queue_remaining;if(!Number.isSafeInteger(n)||n<0)throw Error('队列状态无效');return {remaining:n};},
  comfy_status:(input,call)=>{if(!input||Object.keys(input).length!==1||typeof input.receiptId!=='string')throw Error('无效回执');return status(call,input.receiptId,config(call));},
  comfy_generate:async(input,call)=>{if(!input||Object.keys(input).some(k=>!['kind','text','requestKey'].includes(k))||!['music','video'].includes(input.kind)||typeof input.text!=='string'||!input.text.trim()||input.text.length>4000)throw Error('无效的生成参数');
   call.requireConnectionAction('comfy_generate');
   const payload=input.kind==='video'?{workflow:'h3-flex',prompt:input.text,durationSeconds:5}:{workflow:'music3',caption:input.text,maxDurationSeconds:30};
   const c=config(call);return submitOnce(call,input,()=>runWorkflow({config:c,payload,operationId:randomUUID(),method:'submit',signal:call.signal}));}
 });
}
