import {delimiter,dirname} from 'node:path';
export function pluginCommandPath(directories:readonly string[],inherited=process.env.PATH??''){
 return [...directories,dirname(process.execPath),inherited].filter(Boolean).join(delimiter);
}
