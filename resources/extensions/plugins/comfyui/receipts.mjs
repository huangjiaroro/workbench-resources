import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {openSync,writeFileSync,readFileSync,mkdirSync,renameSync,fsyncSync,closeSync,lstatSync} from 'node:fs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function dir(c){const p=join(c.dataDir,'managed-receipts-v1');mkdirSync(p,{recursive:true,mode:0o700});if(!lstatSync(p).isDirectory())throw Error('回执目录无效');return p;}
function syncDir(p){if(process.platform!=='win32'){const fd=openSync(p,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}}
function write(file,obj){const fd=openSync(file,'wx',0o600);try{writeFileSync(fd,JSON.stringify(obj));fsyncSync(fd);}finally{closeSync(fd);}}
function load(file){const r=JSON.parse(readFileSync(file,'utf8'));if(!r||!['unknown','submitted'].includes(r.state))throw Error('回执损坏，请勿重提');return r;}
function pub(r){return {receiptId:r.receiptId,state:r.state,...(r.jobId?{jobId:r.jobId}:{})};}
export async function submitOnce(call,input,submit){
 const digest=hash([input.kind,input.text]),key=input.requestKey??hash([call.taskId,digest]);
 if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{1,80}$/.test(key))throw Error('无效幂等键');
 const receiptId=hash([call.conversationId,key]),base=dir(call),file=join(base,receiptId+'.json'),account=call.connectionBindingTag(),r={state:'unknown',receiptId,account,digest};
 try{write(file,r);syncDir(base);}catch(e){if(e.code!=='EEXIST')throw e;const old=load(file);if(old.account!==account||old.digest!==digest)throw Error('请求键已绑定其他输入或连接');return pub(old);}
 let result;try{result=await submit();}catch{return pub(r);}
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(result?.remoteJobId??''))return pub(r);
 const complete={...r,state:'submitted',jobId:result.remoteJobId},tmp=join(base,randomUUID()+'.tmp');write(tmp,complete);renameSync(tmp,file);syncDir(base);return pub(complete);
}
export async function status(call,receiptId,config){
 if(!/^[a-f0-9]{64}$/.test(receiptId))throw Error('无效回执');
 const r=load(join(dir(call),receiptId+'.json'));if(r.account!==call.connectionBindingTag())throw Error('当前连接与回执不匹配');
 if(r.state!=='submitted')return pub(r);
 const response=await fetch(new URL('history/'+encodeURIComponent(r.jobId),config.endpoint.replace(/\/?$/,'/')),{headers:config.apiKey?{Authorization:'Bearer '+config.apiKey}:{},redirect:'error',signal:AbortSignal.any([call.signal,AbortSignal.timeout(15000)])});
 if(!response.ok)throw Error('无法查询回执');
 const h=(await response.json())[r.jobId]?.status;
 return {...pub(r),state:h?.status_str==='error'?'failed':h?.completed===true?'completed':'pending'};
}
