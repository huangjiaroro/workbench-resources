// Development tooling materializes the same directory packages used by installation.
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createRequire} from 'node:module';
import {importWorkbenchModule} from './workbench.mjs';import {engineDefinitions,readEnginePackage} from '../package/build-engines.mjs';
const resourceRoot=fileURLToPath(new URL('../../',import.meta.url));
export function preparedClient(id,target=process.platform+'-'+process.arch){const root=join(resourceRoot,'.cache/engine-clients/runtime',target),file=join(root,'engine-clients.json');if(!existsSync(file))return;const entry=JSON.parse(readFileSync(file,'utf8')).clients[id];return entry?{...entry,command:resolve(root,entry.path)}:undefined;}
export async function createEngineDevelopmentRuntime(){
 const {materializePluginPackage}=await importWorkbenchModule('packages/persistence/src/plugins.ts');
 const {engineProviderRegistry}=await importWorkbenchModule('packages/core-sdk/src/engine-provider.ts');
 const {createGeneralHarness}=await importWorkbenchModule('packages/core-sdk/src/harness.ts');
 const directory=mkdtempSync(join(tmpdir(),'workbench-engine-development-')),packages=engineDefinitions().map(info=>readEnginePackage(info.id)),loaded=new Map();
 const pkg=id=>packages.find(pkg=>pkg.definition.id===id)??(()=>{throw Error('Unknown engine: '+id);})();
 const sources=id=>join(materializePluginPackage(pkg(id),directory),'backend');
 const provider=id=>{if(!loaded.has(id)){const root=sources(id);loaded.set(id,engineProviderRegistry([createRequire(join(root,'index.mjs'))('./provider.mjs').default]).get(id));}return loaded.get(id);};
 return {directory,packages,manifests:packages.map(pkg=>pkg.definition),provider,sources,generalHarness:id=>createGeneralHarness(provider(id).generalInstructions),module:(id,path='index.ts')=>import(pathToFileURL(join(sources(id),'packages/core-'+id+'/src',path))),close:()=>rmSync(directory,{recursive:true,force:true})};
}
