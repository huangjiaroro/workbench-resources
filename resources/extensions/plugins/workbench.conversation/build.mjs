import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {resolve,dirname} from 'node:path';
const here=dirname(fileURLToPath(import.meta.url)), host=process.env.WORKBENCH_SOURCE||resolve(here,'../../../../../zero-point-workbench');
const require=createRequire(resolve(host,'apps/desktop/package.json'));
const {build}=await import(require.resolve('vite'));
const react=(await import(require.resolve('@vitejs/plugin-react'))).default;
const modules=resolve(host,'packages/conversation-ui/node_modules');
await build({root:here,configFile:false,plugins:[react()],resolve:{alias:[{find:'@workbench/conversation-ui',replacement:resolve(host,'packages/conversation-ui/src')},{find:/^react-dom(?=\/|$)/,replacement:resolve(modules,'react-dom')},{find:/^react(?=\/|$)/,replacement:resolve(modules,'react')}]},define:{'process.env.NODE_ENV':'"production"'},build:{outDir:'frontend',emptyOutDir:false,lib:{entry:resolve(here,'src/view.tsx'),name:'WorkbenchConversation',formats:['iife'],fileName:()=> 'view.js',cssFileName:'view'},rolldownOptions:{output:{codeSplitting:false}}}});
