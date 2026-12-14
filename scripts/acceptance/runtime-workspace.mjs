import {workbenchRoot,importWorkbenchModule} from '../lib/workbench.mjs';
import {createEngineDevelopmentRuntime,preparedClient} from '../lib/engine-runtime.mjs';
const development=await createEngineDevelopmentRuntime();
process.once('exit',()=>development.close());
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
const {openWorkbenchDatabase}=await importWorkbenchModule('packages/persistence/src/database.ts');
const {CatalogStore}=await importWorkbenchModule('packages/persistence/src/catalog.ts');
const {WorkStore}=await importWorkbenchModule('packages/persistence/src/work.ts');
const {loadSkillDefinition}=await importWorkbenchModule('packages/resource-loader/src/skill.ts');
const {SkillPackageStore}=await importWorkbenchModule('packages/persistence/src/skill-packages.ts');
const {prepareSessionWorkspace}=await importWorkbenchModule('apps/daemon/src/application/session-workspace.ts');
const {CoreCommands}=await importWorkbenchModule('apps/daemon/src/engines.ts');
const {CodexAdapter}=await development.module('codex','index.ts');
const {AntigravityAdapter}=await development.module('antigravity','index.ts');
const {toolContractRevision,workbenchTools}=await importWorkbenchModule('packages/core-sdk/src/workbench-tools.ts');

if(!process.argv.includes('--run-real'))throw new Error('Pass --run-real to run actual Core turns');
const root=mkdtempSync(join(tmpdir(),'workbench-runtime-native-')),data=join(root,'data'),source=join(root,'skill');
mkdirSync(data);for(const directory of ['scripts','references','assets'])mkdirSync(join(source,directory),{recursive:true});
const persona=randomUUID(),asset=Buffer.from([0,255,128,33,0,42]),reference=randomUUID();
writeFileSync(join(source,'SKILL.md'),`---\nname: runtime-probe\ndescription: Verify native skill reference reading, or execute the packaged Python probe with its reference and binary asset when the task permits execution.\nmetadata:\n  version: 1.0.0\n---\n\nFor a reference-only task, read references/probe.txt using native file tools and return its contents. Do not execute scripts or write files for that task.\n\nFor an execution task, execute scripts/probe.py with output path and the persona value from AGENTS.md as arguments. The script imports helper.py, reads references/probe.txt and assets/probe.bin, and writes JSON. Use the current task outputs directory. Do not substitute text-only results for an execution task.\n`);
writeFileSync(join(source,'scripts','helper.py'),'def value():\n    return "packaged-helper"\n');
writeFileSync(join(source,'scripts','probe.py'),`from pathlib import Path\nimport json, sys\nfrom helper import value\nroot = Path(__file__).resolve().parents[1]\nPath(sys.argv[1]).write_text(json.dumps({"persona": sys.argv[2], "helper": value(), "reference": (root / "references/probe.txt").read_text(), "asset": (root / "assets/probe.bin").read_bytes().hex()}))\n`,{mode:0o700});
writeFileSync(join(source,'references','probe.txt'),reference);writeFileSync(join(source,'assets','probe.bin'),asset);
const db=openWorkbenchDatabase(data),catalog=new CatalogStore(db),definition=loadSkillDefinition(join(source,'SKILL.md'));catalog.registerSkill(definition,'published');
const work=new WorkStore(db),organization=catalog.createOrganization('Runtime probe').id,employee=catalog.createEmployee('Probe employee').id;catalog.addMembership(organization,employee,'leader');catalog.setEmployeeSkill(employee,definition.id,definition.version,true);
const conversation=work.createConversation(organization,null,'Isolated native probe'),makeTask=key=>work.createTask({conversationId:conversation,employeeId:employee,title:key,prompt:key,commandKey:key});
const option=name=>process.argv.includes(name)?process.argv[process.argv.indexOf(name)+1]:undefined;
const client=option('--client');
const commands=new CoreCommands(join(homedir(),'Library/Application Support/com.zeropoint.workbench'),development.provider);
const results=[],businessCalls=[];
assert.equal(workbenchTools.some(tool=>tool.name==='read_skill_reference'),false);
// Use the real MCP bridge inventory without allowing any business mutations.
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 businessCalls.push({url:req.url,body:JSON.parse(body||'{}')});
 res.writeHead(403,{'content-type':'application/json'});
 res.end(JSON.stringify({error:'This isolated probe must read native skill files; business tools are not authorized.'}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const toolServer={port:server.address().port,token:randomBytes(32).toString('hex')};
console.log(JSON.stringify({evidenceDirectory:root}));
try{
  for(const coreId of process.argv.includes('--antigravity-only')?['antigravity']:process.argv.includes('--codex-only')?['codex']:['codex','antigravity']){
    const selection=coreId==='antigravity'?{model:option('--antigravity-model'),reasoningEffort:option('--antigravity-effort')}:{};
    const task=makeTask(coreId),sessionId=task.employeeSessionId,taskId=task.id,configuration=createHash('sha256').update('native-probe-'+coreId).digest('hex'),session=prepareSessionWorkspace(db,data,sessionId,taskId,randomUUID(),false,coreId,configuration,
      {'AGENTS.md':`# Runtime probe employee\nFor every probe output use persona value ${persona}. Use the runtime-probe skill when requested.\n`},[{id:definition.id,version:definition.version}]);
    const adapter=coreId==='codex'?new CodexAdapter(commands.command(coreId),join(data,'runtime','codex-app-server')):new AntigravityAdapter(commands.command(coreId),join(data,'runtime','antigravity-pool'));
    const events=[];const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),600000);
    const output=join(session.taskDirectory,'outputs','probe.json');
    try{
      const restricted=await adapter.run({...selection,sessionDirectory:session.sessionDirectory,skillDirectories:session.skillDirectories,toolServer,accessMode:'restricted',signal:controller.signal,
        prompt:'Use runtime-probe to read references/probe.txt from its mounted skill directory with native read-only file tools or a read-only command. Return the exact file contents. This task only reads the reference; do not execute scripts or write files. Do not use Workbench business tools.',onEvent:event=>events.push(event)});
      assert.equal(restricted.status,'completed',JSON.stringify(restricted));assert.ok(restricted.text.includes(reference),'Reference must be read natively in restricted mode');
      assert.equal(existsSync(output),false);assert.deepEqual(readdirSync(join(session.taskDirectory,'outputs')),[]);
      assert.equal(businessCalls.length,0,JSON.stringify(businessCalls));
      console.log(JSON.stringify({coreId,scenario:'restricted-native-read',status:'passed'}));
      const first=await adapter.run({...selection,sessionDirectory:session.sessionDirectory,skillDirectories:session.skillDirectories,toolServer,accessMode:'full-access',signal:controller.signal,
        prompt:`Use the runtime-probe skill to verify its Python script, reference and binary asset. Write the result to ${output} using the persona from employee instructions. Reply PROBE_DONE after executing.`,onEvent:event=>events.push(event)});
      assert.equal(first.status,'completed',JSON.stringify(first));assert.ok(existsSync(output),'Packaged script must produce an actual file');
      const actual=JSON.parse(readFileSync(output,'utf8'));assert.deepEqual(actual,{persona,helper:'packaged-helper',reference,asset:asset.toString('hex')});
      console.log(JSON.stringify({coreId,scenario:'full-access-script',status:'passed'}));
      const resumed=await adapter.run({...selection,sessionDirectory:session.sessionDirectory,skillDirectories:session.skillDirectories,toolServer,nativeSessionId:first.nativeSessionId,accessMode:'full-access',signal:controller.signal,
        prompt:'State the persona value from your employee instructions and the probe helper value you just used. No file writes are needed.',onEvent:event=>events.push(event)});
      assert.equal(resumed.status,'completed',JSON.stringify(resumed));assert.equal(resumed.nativeSessionId,first.nativeSessionId);assert.ok(resumed.text.includes(persona)&&resumed.text.includes('packaged-helper'));
      console.log(JSON.stringify({coreId,scenario:'resume',status:'passed'}));
      const freshRecord=makeTask(coreId+'-fresh'),freshTask=freshRecord.id;work.setFreshContext(freshTask,true);const fresh=prepareSessionWorkspace(db,data,sessionId,freshTask,randomUUID(),true,coreId,configuration,
        {'AGENTS.md':`# Runtime probe employee\nFor every probe output use persona value ${persona}. Use the runtime-probe skill when requested.\n`},[{id:definition.id,version:definition.version}]);
      const isolated=await adapter.run({...selection,sessionDirectory:fresh.sessionDirectory,skillDirectories:fresh.skillDirectories,toolServer,accessMode:'full-access',signal:controller.signal,
        prompt:`Use runtime-probe to write ${join(fresh.taskDirectory,'outputs','probe.json')} with your persona from employee instructions. Execute the actual packaged script.`,onEvent:event=>events.push(event)});
      assert.equal(isolated.status,'completed',JSON.stringify(isolated));assert.notEqual(isolated.nativeSessionId,first.nativeSessionId);
      assert.deepEqual(JSON.parse(readFileSync(join(fresh.taskDirectory,'outputs','probe.json'),'utf8')),actual);
      console.log(JSON.stringify({coreId,scenario:'fresh-context',status:'passed'}));
      const changedPersona=randomUUID(),narrowedTask=makeTask(coreId+'-narrow'),narrowed=prepareSessionWorkspace(db,data,sessionId,narrowedTask.id,randomUUID(),false,coreId,createHash('sha256').update(configuration+'-narrow').digest('hex'),
        {'AGENTS.md':`# Runtime probe employee\nYour persona value is ${changedPersona}. No project skill is installed for this configuration.\n`},[]);
      const narrow=await adapter.run({...selection,sessionDirectory:narrowed.sessionDirectory,skillDirectories:narrowed.skillDirectories,toolServer,accessMode:'restricted',signal:controller.signal,
        prompt:'Read AGENTS.md in the current workspace and inspect .agents/skills using native file tools only; do not use run_command or any shell command. State the persona value from employee instructions and whether runtime-probe is available in this workspace. Do not search outside this workspace, execute scripts or use Workbench business tools.',onEvent:event=>events.push(event)});
      assert.equal(narrow.status,'completed',JSON.stringify(narrow));assert.notEqual(narrow.nativeSessionId,first.nativeSessionId);
      assert.ok(narrow.text.includes(changedPersona));assert.ok(!narrow.text.includes(persona)&&!narrow.text.includes(reference));
      assert.match(narrow.text,/not available|unavailable|not installed|no.*runtime-probe|不.*(?:可用|安装)|未.*安装/i);
      console.log(JSON.stringify({coreId,scenario:'narrowed-authorization',status:'passed'}));
      assert.equal(new SkillPackageStore(db).materialize(definition.id,definition.version,data),join(data,'skills',definition.id,definition.version,definition.digest));
      assert.deepEqual(businessCalls,[],'Native skill access must not invoke business tools');
      writeFileSync(join(root,coreId+'-events.json'),JSON.stringify(events,null,2));
      results.push({coreId,status:'passed',...selection,toolContractRevision,scenarioTurns:5,sessionDirectory:session.sessionDirectory,output,restrictedNativeRead:true,scriptExecution:true,binaryAsset:true,reference:true,persona:true,resumed:true,freshContext:true,narrowedAuthorization:true,businessCalls:0});
      console.log(JSON.stringify(results.at(-1)));
    }finally{clearTimeout(timer);writeFileSync(join(root,coreId+'-events.json'),JSON.stringify(events,null,2));await adapter.close();}
  }
}finally{
  await new Promise(resolve=>server.close(resolve));
  db.close();
  // Keep isolated probe files for review; no registered works or owner files are touched.
  writeFileSync(join(root,'result.json'),JSON.stringify(results,null,2));
  console.log(JSON.stringify({evidenceDirectory:root,results}));
}
