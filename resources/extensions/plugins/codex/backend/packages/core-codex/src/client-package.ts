import {existsSync,readFileSync,realpathSync,statSync,accessSync,constants} from 'node:fs';
import {isAbsolute,join,relative,sep} from 'node:path';
/** Codex's official package includes a separate host for tool execution. */
export function assertCodexPackage(directory:string,version:string,platform=process.platform,arch=process.arch):void{
  const target=platform==='win32'&&arch==='x64'?'x86_64-pc-windows-msvc':platform==='darwin'&&arch==='arm64'?'aarch64-apple-darwin':null;
  if(!target)throw new Error('不支持的Codex 平台');
  const suffix=platform==='win32'?'.exe':'';
  const packageRoot=realpathSync(directory);
  const inside=(path:string)=>{
    const rel=relative(packageRoot,realpathSync(path));
    if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw new Error('Codex 完整包路径越界');
  };
  const file=(path:string,executable=false)=>{
    const absolute=join(directory,path);
    if(!existsSync(absolute)||!statSync(absolute).isFile())throw new Error(`Codex 完整包文件缺失: ${path}，请重新准备引擎客户端`);
    inside(absolute);
    if(executable){try{accessSync(absolute,constants.X_OK);}catch{throw new Error(`Codex 完整包文件不可执行: ${path}`);}}
    return absolute;
  };
  const metadata=JSON.parse(readFileSync(file('codex-package.json'),'utf8'));
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw new Error('Codex 完整包清单无效');
  const expected={layoutVersion:1,version,target,variant:'codex',
    entrypoint:'bin/codex'+suffix,resourcesDir:'codex-resources',pathDir:'codex-path'};
  for(const [key,value] of Object.entries(expected)){
    if(metadata[key]!==value)throw new Error(`Codex 完整包清单不兼容: ${key}`);
  }
  for(const path of ['bin','codex-resources','codex-path']){
    const absolute=join(directory,path);
    if(!existsSync(absolute)||!statSync(absolute).isDirectory())throw new Error(`Codex 完整包目录缺失: ${path}`);
    inside(absolute);
  }
  for(const path of ['bin/codex','bin/codex-code-mode-host','codex-path/rg'])file(path+suffix,true);
  if(platform==='win32')for(const name of ['codex-command-runner.exe','codex-windows-sandbox-setup.exe'])file('codex-resources/'+name,true);
  if(existsSync(join(directory,'codex-resources/zsh')))file('codex-resources/zsh/bin/zsh',true);
}
