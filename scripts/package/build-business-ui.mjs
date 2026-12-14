import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
export async function buildBusinessUI(root){
 const host=pathToFileURL(join(workbenchRoot,'apps/desktop/package.json')),require=createRequire(host);
 const {build}=await import(require.resolve('vite')),{default:react}=await import(require.resolve('@vitejs/plugin-react'));
 const {reactRuntime}=await importWorkbenchModule('packages/conversation-ui/build/react-runtime.ts'),runtime=reactRuntime(host.href);
 await build({root,configFile:false,publicDir:false,plugins:[react(),runtime.plugin],resolve:{alias:[...runtime.alias,{find:'@workbench/ui',replacement:join(workbenchRoot,'packages/conversation-ui/src')},{find:'@workbench/desktop',replacement:join(workbenchRoot,'apps/desktop/src')},{find:'@workbench/protocol',replacement:join(workbenchRoot,'packages/workbench-protocol/src')}]},define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{outDir:join(root,'frontend/assets'),emptyOutDir:true,cssCodeSplit:false,lib:{entry:join(root,'frontend/src/main.tsx'),name:'WorkbenchBusinessPage',formats:['iife'],fileName:()=> 'view.js',cssFileName:'view'}}});
}
