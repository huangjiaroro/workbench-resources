import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {workbenchRoot} from '../lib/workbench.mjs';
import {createEngineDevelopmentRuntime} from '../lib/engine-runtime.mjs';
const runtime=await createEngineDevelopmentRuntime();
try{
  const roots=runtime.manifests.map(m=>runtime.sources(m.id));
  const config=join(runtime.directory,'tsconfig.json');
  writeFileSync(config,JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',moduleResolution:'NodeNext',types:['node'],typeRoots:[join(workbenchRoot,'node_modules/@types')],allowImportingTsExtensions:true,strict:true,noUnusedLocals:true,noUnusedParameters:true,skipLibCheck:true,noEmit:true,erasableSyntaxOnly:true,resolveJsonModule:true},include:roots.map(root=>root+'/**/*.ts')}));
  execFileSync(process.execPath,[join(workbenchRoot,'node_modules/typescript/bin/tsc'),'--project',config],{stdio:'inherit'});
  console.log('Engine package types: '+runtime.manifests.length+' providers checked');
}finally{runtime.close();}
