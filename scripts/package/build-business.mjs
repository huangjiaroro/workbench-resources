import {buildBusinessUI} from './build-business-ui.mjs';
import {cpSync,mkdirSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
const ids=process.argv.slice(2);
for(const id of ids.length?ids:['workbench.memory','workbench.evolution','workbench.voice']){
if(!['workbench.memory','workbench.evolution','workbench.voice'].includes(id))throw Error('Unknown business source');
const root=fileURLToPath(new URL('../../resources/extensions/plugins/'+id+'/',import.meta.url));
for(const name of ['core-sdk','workbench-protocol']){
 const source=join(workbenchRoot,'packages',name,'src'),target=join(root,'backend/packages',name,'src');
 rmSync(target,{recursive:true,force:true});mkdirSync(target,{recursive:true});
 for(const file of readdirSync(source,{withFileTypes:true}))if(file.isFile()&&/\.(ts|mjs|js|json|md)$/.test(file.name))cpSync(join(source,file.name),join(target,file.name));
}
cpSync(join(workbenchRoot,'packages/workbench-protocol/runtime-contract.json'),join(root,'backend/packages/workbench-protocol/runtime-contract.json'));
await buildBusinessUI(root);
if(id!=='workbench.voice'){
 const skills=id==='workbench.memory'?['memory-management','memory-maintenance']:['self-evolution-maintenance'];
 for(const skill of skills){const target=join(root,'skills',skill);rmSync(target,{recursive:true,force:true});mkdirSync(target,{recursive:true});cpSync(fileURLToPath(new URL('../../resources/extensions/skills/'+skill+'/',import.meta.url)),target,{recursive:true});}
}
const {readPluginFiles}=await importWorkbenchModule('packages/resource-loader/src/plugin-files.ts');
const {parsePluginManifest}=await importWorkbenchModule('packages/resource-loader/src/plugin.ts');
const {pluginPackage}=await importWorkbenchModule('packages/resource-loader/src/plugin-package.ts');
const {skillPackageDigest}=await importWorkbenchModule('packages/resource-loader/src/skill.ts');
const files=readPluginFiles(root),definition=parsePluginManifest(readFileSync(join(root,'plugin.yaml'),'utf8'));pluginPackage(definition,files);
console.log(JSON.stringify({id:definition.id,version:definition.version,files:files.length,digest:skillPackageDigest(files)}));

}
