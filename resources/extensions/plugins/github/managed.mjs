export function activate(ctx){
 async function read(input,call,pr,checks=false){
  if(!input||Object.keys(input).some(k=>!pr||k!=='number')||pr&&(!Number.isSafeInteger(input.number)||input.number<1))throw Error('无效查询');
  const c=call.useConnection(),parts=String(c.repository).split('/');
  if(parts.length!==2||parts.some(v=>!/^([A-Za-z0-9_-][A-Za-z0-9_.-]{0,99})$/.test(v))||!c.token)throw Error('仓库连接无效');
  const url='https://api.github.com/repos/'+parts.join('/')+(pr?'/pulls/'+input.number:'');
  const response=await fetch(url,{headers:{Authorization:'Bearer '+c.token,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.any([call.signal,AbortSignal.timeout(15000)])});
  if(!response.ok)throw Error('仓库查询失败');
  const data=await response.json();
  if(checks){
   const sha=data.head?.sha;if(typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha))throw Error('PR 提交编号无效');
   const r=await fetch('https://api.github.com/repos/'+parts.join('/')+'/commits/'+sha+'/check-runs?per_page=50',{headers:{Authorization:'Bearer '+c.token,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.any([call.signal,AbortSignal.timeout(15000)])});
   if(!r.ok)throw Error('检查结果不可用');const out=await r.json();if(!Array.isArray(out.check_runs))throw Error('检查结果无效');
   const page=out.check_runs.slice(0,50),total=Number.isSafeInteger(out.total_count)&&out.total_count>=out.check_runs.length?out.total_count:null;
   return {repository:parts.join('/').toLowerCase(),number:input.number,headSha:sha,total,partial:total===null||total!==page.length,checks:page.map(c=>({name:String(c.name??'').slice(0,160),status:String(c.status??'').slice(0,32),conclusion:c.conclusion?String(c.conclusion).slice(0,32):null}))};
  }
  return pr?{number:input.number,state:data.state==='closed'?'closed':'open',merged:data.merged===true,draft:data.draft===true,title:String(data.title??'').slice(0,256)}:
   {repository:parts.join('/'),private:data.private===true,archived:data.archived===true,defaultBranch:String(data.default_branch??'').slice(0,128)};
 }
 ctx.provide('github.managed',{github_pr_checks:(input,call)=>read(input,call,true,true),github_repository:(input,call)=>read(input,call,false),github_pull_request:(input,call)=>read(input,call,true)});
}
