import {embed} from './runtime.mjs';
function cosine(a,b){
 if(a.length!==b.length)throw Error('embedding_dimension_mismatch');
 // Normalize first to avoid overflow on otherwise finite provider values.
 const unit=v=>{const max=v.reduce((m,n)=>Math.max(m,Math.abs(n)),0),scaled=v.map(n=>n/max),norm=Math.sqrt(scaled.reduce((sum,n)=>sum+n*n,0));return scaled.map(n=>n/norm);};
 const x=unit(a),y=unit(b);return Math.max(-1,Math.min(1,x.reduce((sum,n,i)=>sum+n*y[i],0)));
}
export function activate(ctx){ctx.provide('ollama-embeddings.semantic',{rank:async(input,call)=>{
 if(call.role!=='employee'||!call.taskId||!call.workspaceId||!call.conversationId||!call.useConnection||!call.requireConnectionAction)throw Error('需要当前工作空间已授权向量连接');
 if(typeof input?.query!=='string'||!input.query.trim()||input.query.length>200||!Array.isArray(input.documents)||input.documents.length<1||input.documents.length>8||input.documents.some(x=>typeof x!=='string'||!x.trim()||x.length>1200))throw Error('无效的向量检索输入');
 const check=()=>{call.signal.throwIfAborted();call.requireConnectionAction('semantic_rank');};check();const config=call.useConnection();
 const docs=await embed(config,{inputType:'document',texts:input.documents},call.signal);check();
 const query=await embed(config,{inputType:'query',texts:[input.query]},call.signal);check();
 if(docs.model!==query.model||docs.dimensions!==query.dimensions)throw Error('embedding_model_or_dimension_mismatch');
 return {model:docs.model,dimensions:docs.dimensions,ranked:docs.vectors.map((vector,index)=>({index,score:cosine(vector,query.vectors[0])})).sort((a,b)=>b.score-a.score||a.index-b.index)};
 }});}
