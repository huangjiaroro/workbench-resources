import {loadExtensionPlugins} from '../lib/resource-sources.mjs';
import {importWorkbenchModule} from '../lib/workbench.mjs';
import {join} from 'node:path';
import {extensionPluginRoot} from '../lib/resource-sources.mjs';
const {readPluginFiles}=await importWorkbenchModule('packages/resource-loader/src/plugin-files.ts');
const {pluginPackage}=await importWorkbenchModule('packages/resource-loader/src/plugin-package.ts');
for(const definition of loadExtensionPlugins().filter(item=>!process.argv[2]||item.id===process.argv[2])){const files=readPluginFiles(join(extensionPluginRoot,definition.id));pluginPackage(definition,files);console.log(definition.id+'@'+definition.version+' '+files.length+' files');}
