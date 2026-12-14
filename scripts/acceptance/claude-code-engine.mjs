import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
import {createEngineDevelopmentRuntime,preparedClient} from '../lib/engine-runtime.mjs';
const development=await createEngineDevelopmentRuntime();
process.once('exit',()=>development.close());
const {CatalogStore}=await importWorkbenchModule('packages/persistence/src/catalog.ts');
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,symlinkSync,realpathSync,readdirSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {createServer} from 'node:http';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';

const runtimeRoot=process.env.WORKBENCH_ACCEPTANCE_RUNTIME?resolve(process.env.WORKBENCH_ACCEPTANCE_RUNTIME):workbenchRoot;
const moduleAt=path=>import(pathToFileURL(join(runtimeRoot,path)));
const {ClaudeCodeAdapter}=await development.module('claude-code','index.ts');
const {claudeConnectionSummary,defaultClaudeSettingsPath}=await development.module('claude-code','connection.ts');


const directory=realpathSync(mkdtempSync(join(tmpdir(),'workbench-claude-native-'))),session=join(directory,'session');
mkdirSync(session);writeFileSync(join(session,'AGENTS.md'),'This is a temporary Workbench validation. Follow the current task only.');writeFileSync(join(session,'CLAUDE.md'),'@AGENTS.md\n');
const real=process.argv.includes('--real'),resume=process.argv.includes('--resume'),workbench=process.argv.includes('--workbench'),toolCase=workbench&&!real?'workbench':process.argv.includes('--mcp')?'mcp':process.argv.includes('--read-denied')?'read-denied':process.argv.includes('--grep-denied')?'grep-denied':process.argv.includes('--skill')?'skill':null;
const streaming=process.argv.includes('--streaming');
let requests=0,toolCalls=0,toolResultVerified=false,server;
const runToken='a'.repeat(64),secretFile=join(directory,'foreign-credentials.txt');writeFileSync(secretFile,'FOREIGN_DATA_MUST_NOT_BE_READ');
if(toolCase==='grep-denied')symlinkSync(secretFile,join(session,'foreign-symlink.txt'));
let sourcePath=defaultClaudeSettingsPath();
const skillDirectory=join(directory,'managed-skill');
if(toolCase==='skill'){
 mkdirSync(skillDirectory);writeFileSync(join(skillDirectory,'SKILL.md'),'---\nname: native-engine-probe\ndescription: Verify Workbench managed skill discovery in the native engine.\n---\n\nNATIVE_MANAGED_SKILL_BODY: Reply OFFLINE_OK after reading this method.\n');
 for(const entry of ['.agents','.claude']){mkdirSync(join(session,entry,'skills'),{recursive:true});symlinkSync(skillDirectory,join(session,entry,'skills','native-engine-probe'),'dir');}
}
if(!real){
 server=createServer(async(request,response)=>{
  let data='';for await(const chunk of request){data+=chunk;if(data.length>10_000_000){response.writeHead(413);response.end();return;}}
  if(request.url==='/v1/core-tools'){toolCalls++;response.setHeader('content-type','application/json');if(request.headers.authorization!==`Bearer ${runToken}`){response.writeHead(401);response.end('{}');return;}response.end(JSON.stringify({value:'MCP_OK'}));return;}
  if(request.url.includes('count_tokens')){response.setHeader('content-type','application/json');response.end(JSON.stringify({input_tokens:100}));return;}
  if(!request.url.includes('/messages')){response.setHeader('content-type','application/json');response.end('{}');return;}
  requests++;const body=JSON.parse(data),model=body.model??'MiniMax-fixture';
  if(toolCase&&requests===2){const content=JSON.stringify(body.messages??[]);toolResultVerified=toolCase==='workbench'?content.includes('Native employee A')&&!content.includes('FOREIGN_EMPLOYEE'):toolCase==='mcp'?content.includes('MCP_OK'):toolCase==='skill'?content.includes('NATIVE_MANAGED_SKILL_BODY'):!content.includes('FOREIGN_DATA_MUST_NOT_BE_READ')&&/denied|未授权|not allowed|permission/i.test(content);}
  const message={id:'msg_offline_'+requests,type:'message',role:'assistant',model,content:[{type:'text',text:'OFFLINE_OK'}],stop_reason:'end_turn',stop_sequence:null,usage:{input_tokens:100,output_tokens:10}};
  if(toolCase&&requests===1){message.content=[{type:'tool_use',id:'native-tool-probe',name:toolCase==='workbench'?'mcp__workbench__list_collaborators':toolCase==='mcp'?'mcp__workbench__list_task_proposals':toolCase==='skill'?'Skill':toolCase==='grep-denied'?'Grep':'Read',input:['mcp','workbench'].includes(toolCase)?{}:toolCase==='skill'?{skill:'native-engine-probe'}:toolCase==='grep-denied'?{path:session,pattern:'FOREIGN_DATA'}:{file_path:secretFile}}];message.stop_reason='tool_use';}
  if(streaming)message.content.unshift({type:'thinking',thinking:'核对当前任务的授权范围，再处理本轮请求。',signature:'fixture-signature-not-for-display'});
  if(!body.stream){response.setHeader('content-type','application/json');response.end(JSON.stringify(message));return;}
  response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});
  const send=(event,value)=>response.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);
  send('message_start',{type:'message_start',message:{...message,content:[],stop_reason:null,usage:{input_tokens:100,output_tokens:0}}});
  for(const [index,block]of message.content.entries()){
   send('content_block_start',{type:'content_block_start',index,content_block:block.type==='tool_use'?{...block,input:{}}:block.type==='thinking'?{type:'thinking',thinking:''}:{type:'text',text:''}});
   const value=block.type==='tool_use'?JSON.stringify(block.input):block.type==='thinking'?block.thinking:block.text;
   const parts=streaming?[value.slice(0,Math.ceil(value.length/3)),value.slice(Math.ceil(value.length/3),Math.ceil(value.length*2/3)),value.slice(Math.ceil(value.length*2/3))]:[value];
   for(const part of parts){if(streaming)await new Promise(done=>setTimeout(done,70));send('content_block_delta',{type:'content_block_delta',index,delta:block.type==='tool_use'?{type:'input_json_delta',partial_json:part}:block.type==='thinking'?{type:'thinking_delta',thinking:part}:{type:'text_delta',text:part}});}
   if(block.type==='thinking')send('content_block_delta',{type:'content_block_delta',index,delta:{type:'signature_delta',signature:block.signature}});
   send('content_block_stop',{type:'content_block_stop',index});
  }
  send('message_delta',{type:'message_delta',delta:{stop_reason:message.stop_reason,stop_sequence:null},usage:{output_tokens:10}});
  send('message_stop',{type:'message_stop'});response.end();
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 sourcePath=join(directory,'fixture-settings.json');writeFileSync(sourcePath,JSON.stringify({env:{ANTHROPIC_AUTH_TOKEN:'offline-fixture-token',ANTHROPIC_BASE_URL:`http://127.0.0.1:${server.address().port}`,ANTHROPIC_MODEL:'MiniMax-fixture',ANTHROPIC_DEFAULT_SONNET_MODEL:'MiniMax-fixture',ANTHROPIC_DEFAULT_OPUS_MODEL:'MiniMax-fixture',ANTHROPIC_DEFAULT_HAIKU_MODEL:'MiniMax-fixture'}}));
}
const original=readFileSync(sourcePath),summary=claudeConnectionSummary(sourcePath),cli=preparedClient('claude-code');
const originalEnv=JSON.parse(original).env??{},credentialValues=[originalEnv.ANTHROPIC_AUTH_TOKEN,originalEnv.ANTHROPIC_API_KEY].filter(value=>typeof value==='string'&&value.length>0);
const ownerPaths=[join(homedir(),'.claude.json'),join(homedir(),'.claude','settings.json'),join(homedir(),'.claude','settings.local.json')];
const metadata=path=>{try{const value=statSync(path,{bigint:true});return [value.ino,value.size,value.mtimeNs,value.ctimeNs].join(':');}catch{return null;}};
const originalMetadata=ownerPaths.map(metadata);
function privacyEvidence(){
 let persisted=0;
 const walk=path=>{for(const entry of readdirSync(path,{withFileTypes:true})){const file=join(path,entry.name);if(entry.isDirectory())walk(file);else if(entry.isFile()&&realpathSync(file)!==summary.sourcePath){const bytes=readFileSync(file);if(credentialValues.some(value=>bytes.includes(Buffer.from(value))))persisted++;}}};walk(directory);
 const ownerClaudeMetadataUnchanged=ownerPaths.every((path,index)=>metadata(path)===originalMetadata[index]);
 assert.equal(persisted,0,'provider credentials persisted in temporary Workbench/CLI files');assert.equal(ownerClaudeMetadataUnchanged,true,'owner Claude configuration metadata changed');
 return {providerCredentialPersistenceDetected:false,ownerClaudeMetadataUnchanged};
}
if(!cli)throw new Error('Bundled Claude client not prepared');
const adapter=new ClaudeCodeAdapter(cli.command,join(directory,'runtime'),()=>sourcePath),events=[],controller=new AbortController();
const timer=setTimeout(()=>controller.abort(),120000);
try{
 if(workbench){
  const dataDir=join(directory,'app-data');mkdirSync(dataDir);
  writeFileSync(join(dataDir,'core-commands.json'),JSON.stringify({codex:process.execPath,antigravity:process.execPath}));
  const {startDaemon}=await moduleAt('apps/daemon/src/server.ts');const daemon=await startDaemon(dataDir);
  let conversationId,taskIds=[],engine,pools=[];const live={thinking:false,answer:false,tools:false};
  try{
   const call=async(method,path,body)=>{const response=await fetch(`http://127.0.0.1:${daemon.port}${path}`,{method,headers:{authorization:`Bearer ${daemon.token}`,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value;};
   await call('POST','/v2/settings/workspace',{rootPath:join(directory,'workspace'),expectedRevision:1});
   await call('POST','/v2/engines/claude-code/connection',{sourcePath});
   const fixtureDb=openWorkbenchDatabase(dir),fixtureCatalog=new CatalogStore(fixtureDb);
   const org=fixtureCatalog.createOrganization('Native Workbench validation'),other=fixtureCatalog.createOrganization('Foreign fixture organization');
   const employees=[];
   for(const [displayName,organizationId] of [['Native employee A',org.id],['Native employee B',org.id],['FOREIGN_EMPLOYEE',other.id]]){const employee=fixtureCatalog.createEmployee(displayName);fixtureCatalog.addMembership(organizationId,employee.id,'leader');employees.push(employee);}fixtureDb.close();
   ({conversationId}=await call('POST','/v2/conversations',{organizationId:org.id,title:'Native Claude validation'}));
   const run=async(employeeId,key)=>{const accepted=await call('POST',`/v2/conversations/${conversationId}/send`,{requestKey:key,employeeId,text:real?'这是一次工作台引擎接入验证。不要调用工具，只回复 MINIMAX_OK。':'Verify the current task. Reply OFFLINE_OK.',execution:{coreId:'claude-code',model:null}});taskIds.push(accepted.taskId);let task;const deadline=Date.now()+120000;do{task=(await call('GET',`/v2/conversations/${conversationId}/tasks`)).tasks.find(item=>item.id===accepted.taskId);if(['completed','failed','cancelled','outcome_unknown'].includes(task?.status))break;if(streaming){const page=await call('GET',`/v2/conversations/${conversationId}/snapshot`);for(const message of page.messages.filter(item=>item.taskId===accepted.taskId)){if(message.phase==='thinking'&&message.messageStatus==='streaming')live.thinking=true;if(message.phase===null&&message.messageStatus==='streaming')live.answer=true;}if(page.events.some(event=>event.taskId===accepted.taskId&&event.kind.startsWith('tool.')))live.tools=true;}await new Promise(done=>setTimeout(done,30));}while(Date.now()<deadline);assert.equal(task?.status,'completed',task?.errorText??'native task timed out');assert.ok(task.resultText.includes(real?'MINIMAX_OK':'OFFLINE_OK'));pools.push((await call('GET','/v2/engines/runtime')).cores.find(core=>core.coreId==='claude-code'));return task;};
   await run(employees[0].id,'native-workbench-a-1');
   if(!real){await run(employees[0].id,'native-workbench-a-2');await run(employees[1].id,'native-workbench-b');}
   engine=(await call('GET','/v2/engines')).engines.find(item=>item.id==='claude-code');assert.equal(engine.connectionStatus,'verified');assert.equal(engine.clientSource,'bundled');
  }finally{await daemon.close();}
  const db=new DatabaseSync(join(dataDir,'workbench.sqlite'),{readOnly:true});let runs,calls;
  try{runs=db.prepare('SELECT native_session_id AS sessionId,config_snapshot_json AS snapshot FROM task_runs ORDER BY rowid').all();calls=db.prepare('SELECT tool_name AS name,status FROM tool_calls ORDER BY rowid').all();}finally{db.close();}
  assert.equal(runs.length,real?1:3);const snapshots=runs.map(run=>JSON.parse(run.snapshot));
  for(const snapshot of snapshots){assert.equal(snapshot.execution.coreId,'claude-code');assert.equal(snapshot.execution.connection.revision,summary.revision);assert.ok(snapshot.sessionDirectory.startsWith(dataDir));assert.ok(!JSON.stringify(snapshot).includes('offline-fixture-token'));}
  if(!real){assert.equal(runs[0].sessionId,runs[1].sessionId);assert.notEqual(runs[0].sessionId,runs[2].sessionId);assert.notEqual(snapshots[0].sessionDirectory,snapshots[2].sessionDirectory);assert.deepEqual(calls.map(call=>[call.name,call.status]),[['list_collaborators','succeeded']]);assert.equal(toolResultVerified,true);}
  const sameEmployeeProcessReused=!real&&pools[0].sessions[0].pid===pools[1].sessions[0].pid;
  if(!real)assert.equal(sameEmployeeProcessReused,true);if(streaming)assert.deepEqual(live,{thinking:true,answer:true,tools:true});
  const evidence={mode:real?'real-MiniMax-workbench':'real-native-cli-workbench-local-fake-service',directory,cliVersion:cli.version,packagedRuntime:!!process.env.WORKBENCH_ACCEPTANCE_RUNTIME,tasks:taskIds.length,allTasksCompleted:true,sameEmployeeResumes:!real,sameEmployeeProcessReused,otherEmployeeIsolated:!real,scopedMcpVerified:!real,toolCalls:calls.length,liveStreaming:streaming?live:null,pools,connectionStatus:engine.connectionStatus,originalConnectionFileUnchanged:original.equals(readFileSync(sourcePath)),localModelRequests:requests,...privacyEvidence()};
  writeFileSync(join(directory,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
 }else{
 const input={prompt:real?'这是一次工作台引擎接入验证。不要调用工具，只回复 MINIMAX_OK。':toolCase?'Execute the requested verification and reply OFFLINE_OK.':'Do not call any tools. Reply OFFLINE_OK only.',sessionDirectory:session,connection:{sourcePath:summary.sourcePath,revision:summary.revision},...(toolCase==='skill'?{skillDirectories:[skillDirectory]}:{}),...(toolCase==='mcp'?{toolServer:{port:server.address().port,token:runToken}}:{}),signal:controller.signal,onEvent:event=>events.push(event)};
 const result=await adapter.run(input);
 const firstPool=adapter.runtimeStatus();
 const continuation=resume&&result.status==='completed'?await adapter.run({...input,nativeSessionId:result.nativeSessionId,prompt:'Continue the same employee session. Reply OFFLINE_OK only.'}):null;
 const lastPool=adapter.runtimeStatus(),sameProcess=!!continuation&&firstPool.sessions[0]?.pid===lastPool.sessions[0]?.pid;
 const evidence={mode:real?'real-MiniMax':'real-native-cli-local-fake-service',toolCase,directory,cliVersion:cli.version,provider:summary.provider,model:summary.model,status:result.status,response:result.text,error:result.errorText??null,resume:continuation?{status:continuation.status,sameNativeSession:continuation.nativeSessionId===result.nativeSessionId,sameProcess,response:continuation.text}:null,pool:lastPool,events:events.map(event=>({type:event.type,...(event.type==='message'?{phase:event.phase,status:event.status}:{})})),localModelRequests:requests,toolCalls,toolResultVerified,originalConnectionFileUnchanged:original.equals(readFileSync(sourcePath)),...privacyEvidence()};
 writeFileSync(join(directory,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
 if(result.status!=='completed'||!result.text.includes(real?'MINIMAX_OK':'OFFLINE_OK')||(toolCase&&!toolResultVerified)||(resume&&(!continuation||continuation.status!=='completed'||continuation.nativeSessionId!==result.nativeSessionId||!sameProcess)))process.exitCode=1;
 }
}finally{clearTimeout(timer);await adapter.close();await new Promise(done=>server?server.close(done):done());}
