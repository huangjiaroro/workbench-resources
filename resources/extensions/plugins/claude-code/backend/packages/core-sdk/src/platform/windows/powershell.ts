export const powershellLiteral=(value:string)=>"'"+value.replaceAll("'","''")+"'";
export function powershellArguments(script:string):string[]{
  return ['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')];
}
