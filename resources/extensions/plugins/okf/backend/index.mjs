import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const invoke=`import sys,runpy
sys.path.insert(0,sys.argv[1])
runpy.run_path(sys.argv[1]+'/okf_service.py',run_name='__main__')`;
export function activate(ctx){
  if(!ctx.toolsRoot)throw Error('OKF Python environment is not prepared; run extension Prepare');
  const environment=JSON.parse(readFileSync(join(ctx.toolsRoot,'python.json'),'utf8'));
  const python=environment.kind==='managed'?join(ctx.toolsRoot,environment.executable):environment.executable;
  const source=join(ctx.packageRoot,'vendor','okf');
  const names=['libraries','list','search','read','validate','graph','log','create','put','index'];
  ctx.provide('okf.library',Object.fromEntries(names.map(method=>[method,async(input,call)=>{
    if(call.selectedResource!==undefined && (input?.library!==call.selectedResource || ['libraries','create'].includes(method)))throw Error('Selected library required');
    const actor=call.role==='employee'?'agent:'+call.employeeId:'workbench:'+call.role;
    const result=await ctx.subprocess.run(python,['-I','-B','-X','utf8','-c',invoke,source],{cwd:call.dataDir,signal:call.signal,stdin:JSON.stringify({method,input,actor,dataDir:call.dataDir,selectedResource:call.selectedResource})});
    if(result.code!==0)throw Error('OKF Python command failed: '+result.stderr.slice(-1500));
    const output=JSON.parse(result.stdout);
    if(output?.ok!==true)throw Error(typeof output?.error==='string'?output.error.slice(0,500):'OKF call failed');
    return output.result;
  }])));
}
