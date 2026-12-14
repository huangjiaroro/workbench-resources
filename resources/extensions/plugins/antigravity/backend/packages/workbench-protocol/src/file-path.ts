/** Browser-safe path decoding; this does not grant permission to read the file. */
export function fileReferencePath(value:string):string|undefined {
  let path:string;
  try {
    if(/^file:/i.test(value)){
      const url=new URL(value);
      if(url.protocol!=='file:'||url.search||url.hash||url.username||url.password)return;
      path=(url.hostname?'//'+url.hostname:'')+decodeURIComponent(url.pathname);
      if(/^\/[a-z]:\//i.test(path))path=path.slice(1);
    }else path=decodeURIComponent(value);
  }catch{return;}
  if(!path||path.includes('\0'))return;
  const windows=/^[a-z]:[\\/]/i.test(path)||/^\\\\[^\\]+\\/.test(path);
  if(!windows&&/^[a-z][a-z\d+.-]*:/i.test(path))return;
  return path.replace(/\\/g,'/');
}

export function packageFilePath(path: unknown): string {
  if (
    typeof path !== "string" ||
    !path ||
    path.length > 500 ||
    path !== path.normalize("NFC") ||
    path.includes("\\") ||
    path.split("/").length > 17 ||
    path
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /[\x00-\x1f\x7f<>:"|?*]/.test(p) ||
          /[ .]$/.test(p) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
      )
  )
    throw new Error("包路径不适用于安全跨平台安装");
  return path;
}
