import {readFileSync,writeFileSync,createWriteStream,rmSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Transform,Readable} from 'node:stream';

export function inspectPython(command,args=[]){
  const result=spawnSync(command,[...args,'-I','-B','-c','import sys,json;print(json.dumps({"executable":sys.executable,"version":list(sys.version_info[:3])}))'],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(result.error||result.status!==0)return;
  let info;try{info=JSON.parse(result.stdout.trim());}catch{return;}
  if(!isAbsolute(info.executable)||info.version[0]!==3||info.version[1]<10)return;
  return info;
}
export async function installManagedPython(request){
  const targets=JSON.parse(readFileSync(new URL('./python-lock.json',import.meta.url),'utf8')).targets;
  const entry=targets[request.platform+'-'+request.arch];
  if(!entry)throw Error('OKF Python installer does not support '+request.platform+'-'+request.arch);
  const archive=join(request.targetRoot,'python.tar.gz'),hash=createHash('sha256');let size=0;
  const response=await fetch(entry.url);if(!response.ok||!response.body)throw Error('Python download failed: HTTP '+response.status);
  try{
    await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,_encoding,callback){size+=chunk.length;if(size>entry.bytes){callback(Error('Python archive size mismatch'));return;}hash.update(chunk);callback(null,chunk);}}),createWriteStream(archive,{flags:'wx',mode:0o600}));
    if(size!==entry.bytes||hash.digest('hex')!==entry.sha256)throw Error('Python archive SHA-256 mismatch');
    const extract=spawnSync('tar',['-xzf',archive,'-C',request.targetRoot],{encoding:'utf8',windowsHide:true});
    if(extract.error||extract.status!==0)throw Error('Unable to extract Python: '+(extract.error?.message??extract.stderr));
    const executable=join('python',request.platform==='win32'?'python.exe':'bin/python3');
    const info=inspectPython(join(request.targetRoot,executable));
    if(!info)throw Error('Downloaded Python failed version detection');
    return {kind:'managed',executable,version:info.version};
  }finally{rmSync(archive,{force:true});}
}
export async function preparePython(request){
  let info;
  if(process.env.WB_OKF_PYTHON){
    info=inspectPython(process.env.WB_OKF_PYTHON);
    if(!info)throw Error('Configured WB_OKF_PYTHON is unavailable or older than Python 3.10');
  }else{
    const candidates=request.platform==='win32'?[['py',['-3']],['python3',[]],['python',[]]]:[['python3',[]],['python',[]]];
    for(const [command,args] of candidates){info=inspectPython(command,args);if(info)break;}
  }
  const environment=info?{kind:'system',executable:info.executable,version:info.version}:await installManagedPython(request);
  writeFileSync(join(request.targetRoot,'python.json'),JSON.stringify(environment,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({python:environment.kind,version:environment.version}));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  let input='';for await(const chunk of process.stdin)input+=chunk;
  await preparePython(JSON.parse(input));
}
