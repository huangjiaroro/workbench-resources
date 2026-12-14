import {lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';

function accountIdentity(path:string):string|undefined{
  try{
    const auth=JSON.parse(readFileSync(path,'utf8'));
    if(typeof auth.tokens?.account_id==='string')return 'chatgpt:'+auth.tokens.account_id;
    if(typeof auth.OPENAI_API_KEY==='string'&&auth.OPENAI_API_KEY)return 'api:'+auth.OPENAI_API_KEY;
  }catch{/* Never include malformed credential bytes in diagnostics. */}
  return undefined;
}

/** Stable across token refresh; never expose credential bytes as a runtime key. */
export function codexAccountReference():string {
  const source=resolve(process.env.CODEX_HOME??join(homedir(),'.codex'));
  return createHash('sha256').update(source+'\0'+(accountIdentity(join(source,'auth.json'))??'unavailable')).digest('hex');
}

/** Share only the explicitly selected account/configuration, never its session store. */
export function prepareCodexHome(directory:string,source=process.env.CODEX_HOME??join(homedir(),'.codex'),platform:NodeJS.Platform=process.platform){
  const home=join(directory,'home');
  if(lstatSync(home,{throwIfNoEntry:false})?.isSymbolicLink())throw new Error('Invalid Workbench Codex home');
  mkdirSync(home,{recursive:true,mode:0o700});
  for(const name of ['config.toml','auth.json','requirements.toml','managed_config.toml']){
    const original=resolve(source,name),target=join(home,name),existing=lstatSync(target,{throwIfNoEntry:false});
    if(existing){
      // The vendor may atomically replace auth.json while refreshing its own tokens.
      // Keep that refresh only while it still belongs to the selected source account.
      if(name==='auth.json'&&existing.isFile()){
        const identity=accountIdentity(original);
        if(!identity||identity!==accountIdentity(target))throw new Error('Workbench Codex account reference changed');
        continue;
      }
      if(platform==='win32'&&existing.isFile()&&existing.nlink===1){
        projectFile(original,target);continue;
      }
      if(!existing.isSymbolicLink()||realpathSync(target)!==realpathSync(original))throw new Error('Workbench Codex account/configuration reference changed');
      if(platform==='win32'){rmSync(target);projectFile(original,target);}
    }else if(lstatSync(original,{throwIfNoEntry:false})){
      // Windows file symlinks require elevation or Developer Mode. Project only
      // the selected files into the protected runtime; native history stays private.
      if(platform==='win32')projectFile(original,target);
      else symlinkSync(original,target,'file');
    }
  }
  return home;
}

function projectFile(source:string,target:string):void {
  const bytes=readFileSync(source),existing=lstatSync(target,{throwIfNoEntry:false});
  if(existing&&readFileSync(target).equals(bytes))return;
  const temporary=target+'.'+randomUUID()+'.tmp';
  try{writeFileSync(temporary,bytes,{flag:'wx',mode:0o600});renameSync(temporary,target);}
  finally{rmSync(temporary,{force:true});}
}
