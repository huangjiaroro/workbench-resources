import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
import {createEngineDevelopmentRuntime,preparedClient} from '../lib/engine-runtime.mjs';
const development=await createEngineDevelopmentRuntime();
process.once('exit',()=>development.close());
import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=process.env.WORKBENCH_ACCEPTANCE_RUNTIME?resolve(process.env.WORKBENCH_ACCEPTANCE_RUNTIME):workbenchRoot;
const directory=realpathSync(mkdtempSync(join(tmpdir(),'workbench-engine-metadata-')));
const {CoreCommands,EngineManager}=await import(pathToFileURL(join(root,'apps/daemon/src/engines.ts')));
const {closeSharedAppServer}=await development.module('codex','app-server.ts');
const commands=new CoreCommands(directory,development.provider),manager=new EngineManager(commands,directory,{ids:()=>development.manifests.map(m=>m.id),isActive:()=>true});
try{
 let engines=manager.list(true);const until=Date.now()+100000;
 while(engines.some(engine=>engine.probing)&&Date.now()<until){await new Promise(done=>setTimeout(done,50));engines=manager.list();}
 const evidence={checkedAt:new Date().toISOString(),scope:'Official CLI version/auth/model metadata in a disposable Workbench directory; no model turns, no login/logout, no copied OAuth credentials',directory,packagedRuntime:!!process.env.WORKBENCH_ACCEPTANCE_RUNTIME,
  engines:engines.map(engine=>({id:engine.id,clientSource:engine.clientSource,version:engine.version,authenticationSource:engine.authenticationSource,authentication:engine.authentication,authenticationMethod:engine.authenticationMethod,modelsStatus:engine.modelsStatus,modelCount:engine.models.length,...(engine.id==='claude-code'?{connectionStatus:engine.connectionStatus,provider:engine.provider}:{}),probeFinished:!engine.probing}))};
 writeFileSync(join(directory,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
 if(engines.some(engine=>engine.probing||engine.status!=='installed'))process.exitCode=1;
}finally{manager.close();await closeSharedAppServer(commands.command('codex'),join(directory,'runtime','codex-app-server'));}
