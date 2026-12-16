import {readFileSync,writeFileSync,readdirSync,mkdirSync,cpSync,rmSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
import {engineSettings} from '../../resources/extensions/shared/engines/settings-ui.mjs';
const root=fileURLToPath(new URL('../../resources/extensions/plugins/',import.meta.url));
const {stringify}=createRequire(join(workbenchRoot,'package.json'))('yaml');
const {parsePluginManifest}=await importWorkbenchModule('packages/resource-loader/src/plugin.ts');
const {readPluginFiles}=await importWorkbenchModule('packages/resource-loader/src/plugin-files.ts');
const {pluginPackage}=await importWorkbenchModule('packages/resource-loader/src/plugin-package.ts');
const {skillPackageDigest}=await importWorkbenchModule('packages/resource-loader/src/skill-files.ts');
export function engineDefinitions(){return readdirSync(root).flatMap(id=>{try{return [JSON.parse(readFileSync(join(root,id,'engine.json'),'utf8'))];}catch(error){if(error.code==='ENOENT')return [];throw error;}});}
export function readEnginePackage(id){const directory=join(root,id),files=readPluginFiles(directory),definition=parsePluginManifest(files.find(file=>file.path==='plugin.yaml').content.toString());pluginPackage(definition,files);return {directory,definition,files,digest:skillPackageDigest(files)};}
export function buildEnginePackage(id,version){
 const info=engineDefinitions().find(item=>item.id===id);if(!info)throw Error('Unknown engine: '+id);
 const directory=join(root,id),metadata=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
 version??=metadata.version;
 const backend=join(directory,'backend'),settings=engineSettings(info);
 const write=(path,content)=>{mkdirSync(join(directory,path,'..'),{recursive:true});writeFileSync(join(directory,path),content);};
 function copyTree(from,to){mkdirSync(to,{recursive:true});for(const entry of readdirSync(from,{withFileTypes:true})){
  if(entry.name==='settings-ui.mjs')continue;
  if(entry.isDirectory())copyTree(join(from,entry.name),join(to,entry.name));
  else if(entry.isFile()&&/\.(ts|js|mjs|json|md)$/.test(entry.name))cpSync(join(from,entry.name),join(to,entry.name));
 }}
 for(const name of ['core-sdk','workbench-protocol']){const destination=join(backend,'packages',name,'src');rmSync(destination,{recursive:true,force:true});copyTree(join(workbenchRoot,'packages',name,'src'),destination);}
 cpSync(join(workbenchRoot,'packages/workbench-protocol/runtime-contract.json'),join(backend,'packages/workbench-protocol/runtime-contract.json'));
 copyTree(fileURLToPath(new URL('../../resources/extensions/shared/engines/',import.meta.url)),join(backend,'packages/shared'));
 const yamlVersion=JSON.parse(readFileSync(join(workbenchRoot,'node_modules/yaml/package.json'),'utf8')).version;
 if(id==='claude-code'){
  settings.dependencies.packages=[{id:'yaml',version:yamlVersion,entry:'node_modules/yaml/dist/index.js'}];
  if(!metadata.files.includes('dependencies'))metadata.files.push('dependencies');
  cpSync(join(workbenchRoot,'node_modules/yaml/dist'),join(directory,'dependencies/yaml',yamlVersion,'node_modules/yaml/dist'),{recursive:true});
  for(const file of ['package.json','LICENSE'])cpSync(join(workbenchRoot,'node_modules/yaml',file),join(directory,'dependencies/yaml',yamlVersion,'node_modules/yaml',file));
 }
 write('backend/provider.mjs','export {'+info.provider+' as default} from "./packages/core-'+id+'/src/provider.ts";\n');
 write('backend/index.mjs',settings.backendSource);
 const managed=typeof createRequire(join(backend,'provider.mjs'))('./provider.mjs').default.control.prepare==='function';
 if(managed)write('backend/prepare.mjs',"import provider from './provider.mjs';\nlet input='';for await(const chunk of process.stdin)input+=chunk;\nconst request=JSON.parse(input);\nawait provider.control.prepare?.({runtimeRoot:request.targetRoot,signal:new AbortController().signal});\n");
 else if(existsSync(join(backend,'prepare.mjs')))rmSync(join(backend,'prepare.mjs'));
 const ui=settings.views.map(({frontend,...view})=>{
  const base='frontend/'+view.id;write(base+'/index.html',frontend.html);write(base+'/view.css',frontend.css);write(base+'/view.js',frontend.js);
  return {...view,entry:base+'/index.html',height:640,contexts:['workbench'],permissions:[],styles:[base+'/view.css'],scripts:[base+'/view.js']};
 });
 const declaration={format:4,id,version,name:info.name,description:info.name+' 引擎扩展',docs:'README.md',main:'backend/index.mjs',engine:true,...(managed?{prepare:{path:'backend/prepare.mjs',interpreter:'node',timeoutSeconds:600}}:{}),dependencies:settings.dependencies,provides:settings.provides,consumes:settings.consumes,ui};
 write('plugin.yaml',stringify(declaration));metadata.version=version;write('package.json',JSON.stringify(metadata,null,2)+'\n');
 return readEnginePackage(id);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){for(const {id} of engineDefinitions().filter(info=>!process.argv[2]||info.id===process.argv[2])){const pkg=buildEnginePackage(id);console.log(JSON.stringify({id,version:pkg.definition.version,files:pkg.files.length,digest:pkg.digest}));}}
