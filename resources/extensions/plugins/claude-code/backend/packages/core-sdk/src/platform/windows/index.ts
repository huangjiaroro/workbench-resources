import {symlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {parse,resolve} from 'node:path';
import {powershellArguments,powershellLiteral} from './powershell.ts';
export function protectDataDirectory(path:string):void {
  if(resolve(path)===parse(resolve(path)).root)throw new Error('应用数据目录不能是磁盘根目录');
  // New files inherit this private DACL; chmod does not provide this on Windows.
  const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';
  [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);
  try{$path=$env:WORKBENCH_PRIVATE_PATH;
  $user=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;
  $acl=[System.Security.AccessControl.DirectorySecurity]::new();
  $acl.SetAccessRuleProtection($true,$false);
  foreach($sid in @($user,[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){
    $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow');$acl.AddAccessRule($rule)
  };
  [System.IO.Directory]::SetAccessControl($path,$acl)
  }catch{[Console]::Error.WriteLine($_.Exception.Message);exit 1}`;
  // A fresh security descriptor modifies only the DACL. Set-Acl can also try
  // to persist audit/owner fields and require privileges a normal user lacks.
  try{execFileSync('powershell.exe',powershellArguments(script),{env:{...process.env,WORKBENCH_PRIVATE_PATH:path},windowsHide:true,timeout:15000,encoding:'utf8',stdio:'pipe'});}
  catch(error){
    const detail=error&&typeof error==='object'&&'stderr' in error?String(error.stderr??'').trim().slice(0,800):'';
    throw new Error('Windows 数据目录访问权限设置失败'+(detail?'：'+detail:'，请检查当前用户是否拥有该目录的访问权限'));
  }
}
export function linkPackageDirectory(target:string,path:string):void {symlinkSync(target,path,'junction');}
export function policyHookCommand(args:readonly string[]):string {
  return ['powershell.exe',...powershellArguments('& '+args.map(powershellLiteral).join(' ')+'; exit $LASTEXITCODE')].join(' ');
}

export {ownedProcessOptions,signalProcess,processSnapshot,killProcessIdentities} from './process.ts';
export {platformWorkbenchTools,platformWorkbenchInstructions} from './tools.ts';
