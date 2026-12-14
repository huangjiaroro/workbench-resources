import {sharedWorkspaceFiles} from '../../zero-point-workbench/packages/persistence/src/workspace-files.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {mkdirSync,writeFileSync,symlinkSync,linkSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {ConversationFiles} from '../../zero-point-workbench/packages/persistence/src/conversation-files.ts';
import {fileURLToPath} from 'node:url';
import {fromFiles,platformFixture} from '../../zero-point-workbench/tests/helpers/format4-platform.mjs';
import {ResourceLibraryStore} from '../../zero-point-workbench/packages/persistence/src/resource-library.ts';
import {PluginConnections} from '../../zero-point-workbench/apps/daemon/src/plugin-connections.ts';
import {selectPluginConnection,setConnectionAction} from '../../zero-point-workbench/apps/daemon/src/application/managed-plugin-connections.ts';
import {EmployeeExtensionServices} from '../../zero-point-workbench/apps/daemon/src/application/employee-extension-services.ts';
import {createOwnedWorkspace,openPersonalWorkspace} from '../../zero-point-workbench/packages/persistence/src/personal-workspace.ts';
import {WorkStore} from '../../zero-point-workbench/packages/persistence/src/work.ts';
import {CatalogStore} from '../../zero-point-workbench/packages/persistence/src/catalog.ts';
const roots=fileURLToPath(new URL('../resources/extensions/plugins/',import.meta.url));
function actual(id){const dir=join(roots,id);return fromFiles(readdirSync(dir,{recursive:true}).filter(path=>statSync(join(dir,path)).isFile()).map(path=>({path,content:readFileSync(join(dir,path)),executable:false})));}
test('source resource manifests and handlers dispatch through Cordis with explicit account and bounded operations',async t=>{
 const gh=actual('github'),comfy=actual('comfyui'),w=await platformFixture(t,[gh,comfy]),lib=new ResourceLibraryStore(w.db);
 for(const pkg of [gh,comfy]){const {id,version}=pkg.definition;w.resources.plugins.register(pkg.definition,pkg.files,'imported');lib.install('plugin',id,version,lib.status('plugin',id).libraryRevision);await w.p.restore();await w.p.enable(id);}
 const cat=new CatalogStore(w.db),work=new WorkStore(w.db),e=cat.createEmployee('Test').id;const conv=createOwnedWorkspace(w.db,{providerId:'fixture.team',requestKey:'managed-primary',title:'Managed integrations',employeeIds:[e]}).conversationId,task=work.createTask({employeeId:e,conversationId:conv,title:'Test',prompt:'Local',commandKey:'fixture'}).id;
 let ext=new EmployeeExtensionServices(w.p,work),connections=new PluginConnections(w.db,w.root);
 let loseReply=false;const calls=[],backup=globalThis.fetch;t.after(()=>globalThis.fetch=backup);
 globalThis.fetch=async(url,opts)=>{calls.push([String(url),opts.method??'GET']);assert.equal(opts.redirect,'error');
  if(String(url).startsWith('https://api.github.com/repos/fake/repo')){assert.equal(opts.headers.Authorization,'Bearer fixture-github');return Response.json(String(url).includes('/check-runs?')?{total_count:1,check_runs:[{name:'Fixture CI',status:'completed',conclusion:'success'}]}:String(url).endsWith('/pulls/12')?{state:'closed',merged:true,title:'Done',head:{sha:'a'.repeat(40)}}:{private:true,default_branch:'main'});}
  if(String(url)==='http://fixture.invalid:8188/history/fixture-job')return Response.json({'fixture-job':{status:{completed:true}}});
  assert.equal(String(url),'http://fixture.invalid:8188/prompt');assert.equal(opts.headers.Authorization,'Bearer fixture-comfy');
  if(opts.method==='POST'){if(loseReply){loseReply=false;throw Error('synthetic lost acknowledgement');}const data=JSON.parse(opts.body);assert.ok(data.prompt);assert.ok(data.client_id);return Response.json({prompt_id:'fixture-job'});}
  return Response.json({exec_info:{queue_remaining:2}});};
 const invoke=(plugin,tool,input)=>ext.execute(task,'call_extension_tool',{extensionId:plugin.definition.id,toolId:tool,expectedVersion:plugin.definition.version,input},new AbortController().signal);
 await assert.rejects(invoke(gh,'github_repository',{}));await assert.rejects(invoke(comfy,'comfy_queue',{}));assert.equal(calls.length,0);
 const a=connections.configure('github','selected',{token:'fixture-github',repository:'fake/repo'}),b=connections.configure('comfyui','selected',{apiKey:'fixture-comfy',endpoint:'http://fixture.invalid:8188'});selectPluginConnection(w.db,conv,'github',a.connectionId);selectPluginConnection(w.db,conv,'comfyui',b.connectionId);
 assert.equal((await invoke(gh,'github_repository',{})).defaultBranch,'main');assert.equal((await invoke(gh,'github_pull_request',{number:12})).merged,true);assert.equal((await invoke(gh,'github_pr_checks',{number:12})).checks[0].conclusion,'success');
 assert.deepEqual(await invoke(comfy,'comfy_queue',{}),{remaining:2});const prior=calls.length;await assert.rejects(invoke(comfy,'comfy_generate',{kind:'music',text:'test'}));assert.equal(calls.length,prior);setConnectionAction(w.db,conv,'comfyui',b.connectionId,'comfy_generate',true);for(const kind of ['music','video'])assert.equal((await invoke(comfy,'comfy_generate',{kind,text:'mock content'})).jobId,'fixture-job');
 const stable={kind:'music',text:'stable fixture',requestKey:'repeatable-job'};
 const attempts=()=>calls.filter(c=>c[1]==='POST').length;
 const before=attempts(),receipt=await invoke(comfy,'comfy_generate',stable);assert.equal(receipt.state,'submitted');assert.match(receipt.receiptId,/^[a-f0-9]{64}$/);
 assert.deepEqual(await invoke(comfy,'comfy_generate',stable),receipt);assert.equal(attempts(),before+1);
 await assert.rejects(invoke(comfy,'comfy_generate',{...stable,text:'conflicting content'}));assert.equal(attempts(),before+1);
 await w.restart();ext=new EmployeeExtensionServices(w.p,work);
 assert.deepEqual(await invoke(comfy,'comfy_generate',stable),receipt);assert.equal(attempts(),before+1);
 assert.equal((await invoke(comfy,'comfy_status',{receiptId:receipt.receiptId})).state,'completed');
 loseReply=true;const unknown={...stable,requestKey:'unknown-job'},lost=await invoke(comfy,'comfy_generate',unknown);assert.equal(lost.state,'unknown');assert.deepEqual(await invoke(comfy,'comfy_generate',unknown),lost);assert.equal(attempts(),before+2);
 selectPluginConnection(w.db,conv,'comfyui',null);selectPluginConnection(w.db,conv,'comfyui',b.connectionId);await assert.rejects(invoke(comfy,'comfy_generate',{kind:'music',text:'test'}));
 for(const room of [openPersonalWorkspace(cat,work,e),createOwnedWorkspace(w.db,{providerId:'fixture.team',requestKey:'room',title:'Fresh team',employeeIds:[e]})]){
   const {id:job}=work.createTask({conversationId:room.conversationId,employeeId:e,title:'Neutral',prompt:'Mock only',commandKey:'neutral'});
   const tools=()=>ext.nativeTools(job).map(t=>t.name),run=()=>ext.execute(job,'call_extension_tool',{extensionId:'comfyui',toolId:'comfy_generate',expectedVersion:comfy.definition.version,input:{kind:'music',text:'mock'}},new AbortController().signal);
   for(const [id,skill] of [['comfyui','comfy-managed'],['github','github-managed']]){
     assert.ok(ext.catalog(job).skills.some(s=>s.extensionId===id&&s.id===skill));
     const doc=await ext.execute(job,'read_extension_skill',{extensionId:id,skillId:skill,expectedVersion:'1.1.0'},new AbortController().signal);assert.match(doc.content,/工作区/);
   }
   let mark=calls.length;assert.ok(!tools().includes('comfy_generate'));await assert.rejects(run());assert.equal(calls.length,mark);
   selectPluginConnection(w.db,room.conversationId,'comfyui',b.connectionId);assert.ok(tools().includes('comfy_queue'));assert.ok(!tools().includes('comfy_generate'));await assert.rejects(run());assert.equal(calls.length,mark);
   setConnectionAction(w.db,room.conversationId,'comfyui',b.connectionId,'comfy_generate',true);assert.ok(tools().includes('comfy_generate'),'approved neutral tool must appear');assert.equal((await run()).jobId,'fixture-job');assert.equal(calls.length,mark+1);
   setConnectionAction(w.db,room.conversationId,'comfyui',b.connectionId,'comfy_generate',false);assert.ok(!tools().includes('comfy_generate'));await assert.rejects(run());assert.equal(calls.length,mark+1);
 }
 const count=calls.length;await assert.rejects(invoke(gh,'github_repository',{url:'https://other.invalid'}));await assert.rejects(invoke(comfy,'comfy_generate',{kind:'video',text:'test',referenceImages:['/not/read']}));connections.setEnabled(b.connectionId,b.configRevision,false);await assert.rejects(invoke(comfy,'comfy_queue',{}));assert.equal(calls.length,count);
});

test('actual local media/document and MiniMax employee tools use task-linked inputs or owner-pinned account only',async t=>{
 const pkgs=['media','local-document-inspector','minimax-cli'].map(actual),w=await platformFixture(t,pkgs),lib=new ResourceLibraryStore(w.db);
 for(const pkg of pkgs){const {id,version}=pkg.definition;w.resources.plugins.register(pkg.definition,pkg.files,'imported');lib.install('plugin',id,version,lib.status('plugin',id).libraryRevision);await w.p.restore();await w.p.enable(id);}
 const cat=new CatalogStore(w.db),work=new WorkStore(w.db),e=cat.createEmployee('Fixture').id,space=openPersonalWorkspace(cat,work,e),conv=space.conversationId;
 const mk=k=>work.createTask({conversationId:conv,employeeId:e,title:k,prompt:k,commandKey:k}).id,task=mk('task-a'),other=mk('task-b');
 const ext=new EmployeeExtensionServices(w.p,work),invoke=(pid,name,input,who=task)=>Promise.resolve().then(()=>ext.execute(who,'call_extension_tool',{extensionId:pid,toolId:name,expectedVersion:pkgs.find(p=>p.definition.id===pid).definition.version,input},new AbortController().signal));
 const input=(name,bytes)=>{const id=randomUUID(),p=new ConversationFiles(w.db).path(conv,'attachments',id,name);
 mkdirSync(dirname(p),{recursive:true});writeFileSync(p,bytes);
 w.db.prepare("INSERT INTO conversation_attachments(id,project_id,conversation_id,request_key,name,sha256,bytes,received,state,created_at) VALUES(?,NULL,?,?,?,?,?,?,'ready','now')").run(id,conv,id,name,createHash('sha256').update(bytes).digest('hex'),bytes.length,bytes.length);w.db.prepare('INSERT INTO task_attachment_inputs VALUES(?,?)').run(task,id);return id;};
 const text=input('test.md',Buffer.from('# One\n正文')),img=input('fixture.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jO7sAAAAASUVORK5CYII=','base64'));
 assert.deepEqual((await invoke('local-document-inspector','document_inspect',{attachmentId:text})).headings,[{level:1,text:'One'}]);
 assert.equal((await invoke('media','media_header',{attachmentId:img})).width,1);
 await assert.rejects(invoke('media','media_header',{attachmentId:img},other));await assert.rejects(invoke('media','media_header',{attachmentId:'/private/secret'}));await assert.rejects(invoke('local-document-inspector','document_inspect',{attachmentId:img}));
 const team=createOwnedWorkspace(w.db,{providerId:'fixture.team',requestKey:'media-team',title:'Test',employeeIds:[e]}),teamJob=work.createTask({conversationId:team.conversationId,employeeId:e,title:'Read',prompt:'Test',commandKey:'read'}).id;
 const own=sharedWorkspaceFiles(w.db,team.conversationId,true),doc=join(own.artifacts,'result.md');writeFileSync(doc,'# Result');
 const inspect=(path,who=teamJob)=>invoke('local-document-inspector','document_inspect',{artifactPath:path},who);
 assert.equal((await inspect('artifacts/result.md')).headings[0].text,'Result');await assert.rejects(inspect('artifacts/result.md',task));await assert.rejects(inspect('artifacts/../result.md'));await assert.rejects(inspect(doc));
 symlinkSync(doc,join(own.artifacts,'bad.md'));await assert.rejects(inspect('artifacts/bad.md'));linkSync(doc,join(own.artifacts,'hard.md'));await assert.rejects(inspect('artifacts/hard.md'));
 assert.ok(ext.catalog(task).skills.some(s=>s.id==='minimax-video-status-method'));
 const pid='minimax-cli',tool='minimax_video_status',tokens=new PluginConnections(w.db,w.root),acc=tokens.configure(pid,'fixture',{region:'cn',apiKey:'no-real-credential',allowedVideoTaskId:'fixture-only'});let n=0;
 const saved=globalThis.fetch;t.after(()=>globalThis.fetch=saved);globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://api.minimax.cn/v1/query/video_generation?task_id=fixture-only');assert.equal(opts.redirect,'error');n++;return Response.json({status:'Success',base_resp:{status_code:0},file_id:'not-returned'});};
 await assert.rejects(invoke(pid,tool,{}));selectPluginConnection(w.db,conv,pid,acc.connectionId);assert.deepEqual(await invoke(pid,tool,{}),{status:'Success'});await assert.rejects(invoke(pid,tool,{task_id:'another'}));assert.equal(n,1);
});
