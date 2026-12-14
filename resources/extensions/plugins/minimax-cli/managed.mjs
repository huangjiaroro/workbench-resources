export function activate(ctx){ctx.provide('minimax-cli.managed',{minimax_video_status:async(input,call)=>{
 if(!input||Object.keys(input).length)throw Error('该查询不接受参数');
 const c=call.useConnection(),origin=c.region==='cn'?'https://api.minimax.cn':c.region==='global'?'https://api.minimax.io':null;
 if(!origin||!c.apiKey||typeof c.allowedVideoTaskId!=='string'||!/^[-\w]{1,96}$/.test(c.allowedVideoTaskId))throw Error('请所有者在选定连接中配置要查询的视频任务');
 const r=await fetch(origin+'/v1/query/video_generation?task_id='+encodeURIComponent(c.allowedVideoTaskId),{headers:{Authorization:'Bearer '+c.apiKey},redirect:'error',signal:AbortSignal.any([call.signal,AbortSignal.timeout(15000)])});
 if(!r.ok)throw Error('任务状态暂时不可用');const d=await r.json();if(d.base_resp?.status_code!==0||!['Preparing','Queueing','Processing','Success','Fail'].includes(d.status))throw Error('无效的任务状态');
 return {status:d.status};
}});}
