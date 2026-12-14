import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const chrome=[process.env.WB_CHROMIUM,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p&&existsSync(p));
test('real pet stylesheet keeps progress board, notice, quip and close controls inside each anchored native viewport', {skip:!chrome}, t=>{
 const css=readFileSync(new URL('../../resources/extensions/plugins/workbench.desktop-pet/src/DesktopPet.css',import.meta.url),'utf8');
 const dir=mkdtempSync(join(tmpdir(),'wb-pet-layout-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'geometry.html');
 writeFileSync(file,`<!doctype html><meta charset=utf-8><style>${css}</style><div id="fixture" class="pet-shell"><button class="pet-character"></button></div><pre id="result"></pre>
 <script>const results=[],s=document.querySelector('#fixture');for(const klass of ['pet-board','pet-bubble','pet-bubble pet-quip'])for(const sprite of [84,140,252,385])for(const side of [0,1])for(const bottom of [0,1])for(const available of [245,720]){
 if(sprite+8>available)continue;const w=Math.min(available,Math.max(sprite+8,klass==='pet-board'?338:292)),h=sprite+14+(klass==='pet-board'?222:100);
 Object.assign(s.style,{position:'absolute',left:(side?available-w:0)+'px',top:(bottom?700-h:0)+'px',width:w+'px',height:h+'px'});s.style.setProperty('--pet-size',sprite+'px');
 const panel=document.createElement('div');panel.className=klass;panel.innerHTML='<button class="pet-bubble-text">任务进度：检查文本及关闭操作</button><button class="pet-close">×</button>';s.append(panel);
 const r=panel.getBoundingClientRect(),a=s.getBoundingClientRect(),close=panel.lastChild.getBoundingClientRect();
 if(r.left<a.left-.01||r.right>a.right+.01||r.top<a.top-.01||r.bottom>a.bottom+.01||close.right>a.right+.01)results.push({klass,sprite,w,left:r.left-a.left,right:a.right-r.right});
 panel.remove();
 }document.querySelector('#result').textContent=JSON.stringify(results);</script>`);
 const result=spawnSync(chrome,['--headless','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000});
 assert.equal(result.status,0);assert.deepEqual(JSON.parse(result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)[1]),[]);
});
