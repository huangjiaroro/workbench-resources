import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('./assets/',import.meta.url));
const ui=fileURLToPath(new URL('../../extensions/plugins/pixel-studio/ui/',import.meta.url));
const inline=(file,mime)=>`data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
const office={}; for(const name of ['floor','wall','library','lounge','restroom','cafe','door']) office[name]=inline(path.join(dir,'office',name+'.webp'),'image/webp');
const team={};for(const key of fs.readdirSync(path.join(dir,'characters')).sort()){const base=path.join(dir,'characters',key), manifest=JSON.parse(fs.readFileSync(path.join(base,'manifest.json'),'utf8'));for(const action of Object.values(manifest.actions)){if(path.basename(action.path)!==action.path)throw Error('invalid action path');action.src=inline(path.join(base,action.path),'video/webm');}team[key]=manifest;}
for(const [file,name,data] of [['office-assets.js','PixelStudioOfficeArt',office],['webm-assets.js','PixelStudioWebMAssets',team]])fs.writeFileSync(path.join(ui,file),`window.${name}=${JSON.stringify(data)};\n`);
