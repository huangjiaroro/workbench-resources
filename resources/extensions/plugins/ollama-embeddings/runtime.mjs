function client(config,signal){
  const base=new URL(config.baseUrl);
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw new Error('invalid_embeddings_url');
  const headers={'Content-Type':'application/json',...(config.apiKey?{Authorization:`Bearer ${config.apiKey}`}:{})};
  return async(path,options={})=>{
    const response=await fetch(new URL(path,base.href.replace(/\/?$/,'/')),{...options,headers,redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(150000)]):AbortSignal.timeout(150000)});
    if(!response.ok)throw new Error(`embeddings_http_${response.status}`);
    // Bound response memory independently of untrusted Content-Length.
    let size=0;const parts=[];for await(const chunk of response.body){size+=chunk.length;if(size>4_000_000)throw new Error('embeddings_response_too_large');parts.push(chunk);}
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  };
}

export async function probe(config){
  const result=await client(config)('models');
  const available=Array.isArray(result.data)&&result.data.some(m=>m.id===config.model);
  return {ready:available,missing:available?[]:[config.model]};
}

export async function embed(config,payload,signal){
  if(!payload||!['document','query'].includes(payload.inputType)||!Array.isArray(payload.texts)||!payload.texts.length||payload.texts.length>8||payload.texts.some(t=>typeof t!=='string'||!t.trim()||t.length>2000))throw new Error('invalid_embeddings_input');
  const input=payload.texts.map(text=>payload.inputType==='query'&&/^qwen3-embedding/i.test(config.model)?`Instruct: Given a query, retrieve relevant passages that answer the query\nQuery: ${text}`:text);
  const result=await client(config,signal)('embeddings',{method:'POST',body:JSON.stringify({model:config.model,input,encoding_format:'float'})});
  if(!Array.isArray(result.data)||result.data.length!==input.length)throw new Error('invalid_embeddings_count');
  const entries=result.data.slice().sort((a,b)=>a.index-b.index),vectors=entries.map((row,i)=>{
    if(row.index!==i||!Array.isArray(row.embedding)||!row.embedding.length||row.embedding.length>16384||row.embedding.some(n=>typeof n!=='number'||!Number.isFinite(n))||!row.embedding.some(n=>n!==0))throw new Error('invalid_embedding_vector');
    return row.embedding;
  });
  if(vectors.some(v=>v.length!==vectors[0].length)||result.model&&result.model!==config.model)throw new Error('embedding_model_mismatch');
  return {model:config.model,dimensions:vectors[0].length,vectors};
}
