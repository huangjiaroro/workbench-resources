import {workbenchRoot,workbenchRequire,importWorkbenchModule} from '../lib/workbench.mjs';
import {createEngineDevelopmentRuntime,preparedClient} from '../lib/engine-runtime.mjs';
const development=await createEngineDevelopmentRuntime();
process.once('exit',()=>development.close());
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
const WebSocket=workbenchRequire('ws');
const { openWorkbenchDatabase }=await importWorkbenchModule('packages/persistence/src/database.ts');
const { CatalogStore }=await importWorkbenchModule('packages/persistence/src/catalog.ts');
const { WorkStore }=await importWorkbenchModule('packages/persistence/src/work.ts');
const { MemoryStore }=await importWorkbenchModule('packages/persistence/src/memory.ts');
const { TaskRunner }=await importWorkbenchModule('apps/daemon/src/runner.ts');
const { SendMessageService }=await importWorkbenchModule('apps/daemon/src/application/send-message.ts');
const { VoiceInputService }=await importWorkbenchModule('apps/daemon/src/application/voice-input.ts');
const { CodexAdapter }=await development.module('codex','index.ts');

if (!process.argv.includes('--live'))
  throw Error(
    'Use --live only with explicit authorization for ChatGPT voice/model usage. This probe uses synthetic audio, never the microphone.'
  );
const root = workbenchRoot;
const directory = mkdtempSync(join(tmpdir(), 'workbench-voice-live-'));
const command=process.env.CODEX_CLI??preparedClient('codex','darwin-arm64')?.command;
if(!command)throw Error('请先准备 Codex 客户端或指定 CODEX_CLI');
const owner = { kind: 'owner', id: 'local-owner' };
const evidence = {
  at: new Date().toISOString(),
  directory,
  version,
  microphoneUsed: false,
  apiKeyUsed: false,
  checks: {},
  nativeInputs: [],
};
const save = () =>
  writeFileSync(join(directory, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(predicate, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await predicate()) return;
    await delay(250);
  }
  throw Error('probe timed out');
}
let db, voice, runner, chrome, ws, inspect;
try {
  db = openWorkbenchDatabase(directory);
  const catalog = new CatalogStore(db),
    work = new WorkStore(db);
  const org = catalog.createOrganization('Voice acceptance').id,
    employeeId = catalog.createEmployee('语音测试负责人').id;
  catalog.addMembership(org, employeeId, 'leader');
  const conversationId = work.createConversation(org, null, 'Synthetic voice acceptance');
  const execution = {
    coreId: 'codex',
    model: 'gpt-6.1-sol',
    requestedModel: 'gpt-6.1-sol',
    reasoningEffort: 'low',
    accessMode: 'restricted',
  };
  const native = new CodexAdapter(command, join(directory, 'runtime', 'codex-app-server'));
  const adapter = {
    id: 'codex',
    run: (input) => {
      evidence.nativeInputs.push({ nativeSessionId: input.nativeSessionId ?? null });
      save();
      return native.run(input);
    },
    close: () => native.close(),
  };
  runner = new TaskRunner(work, catalog, new MemoryStore(db), directory, [adapter], 2, () => execution);
  const commands = new SendMessageService(
    work,
    catalog,
    () => execution,
    (id, core, defer) => runner.deliver(id, core, defer)
  );
  voice = new VoiceInputService(work, commands, directory, () => command,undefined,()=>development.provider('codex').voice);
  const entry = join(directory, 'browser-entry.ts');
  writeFileSync(
    entry,
    `import {VoiceController} from ${JSON.stringify(join(root, 'packages/conversation-ui/src/voice-controller.ts'))};\nimport {BrowserVoiceMedia} from ${JSON.stringify(join(root, 'packages/conversation-ui/src/voice-media.ts'))};\nwindow.VoiceProbe={VoiceController,BrowserVoiceMedia};\n`
  );
  const require = createRequire(join(root, 'apps/desktop/package.json'));
  const { build } = await import(require.resolve('vite'));
  const built = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    build: {
      write: false,
      target: 'es2022',
      lib: { entry, formats: ['iife'], name: 'VoiceProbe' },
      rolldownOptions: {},
    },
  });
  const output = Array.isArray(built) ? built.flatMap((value) => value.output) : built.output;
  const code = output.find((x) => x.type === 'chunk' && x.isEntry).code;
  chrome = spawn(
    process.env.WORKBENCH_TEST_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--mute-audio',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${join(directory, 'chrome')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      '--autoplay-policy=no-user-gesture-required',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const endpoint = await new Promise((resolveEndpoint, reject) => {
    let error = '';
    const timer = setTimeout(() => reject(Error('Chrome startup timed out')), 15000);
    chrome.stderr.on('data', (b) => {
      error = (error + b).slice(-3000);
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(error);
      if (m) {
        clearTimeout(timer);
        resolveEndpoint(m[1]);
      }
    });
    chrome.once('exit', (c) => {
      clearTimeout(timer);
      reject(Error('Chrome exited ' + c));
    });
  });
  const tabs = await (await fetch(new URL(endpoint).origin.replace('ws:', 'http:') + '/json/list')).json();
  ws = new WebSocket(tabs.find((x) => x.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.once('open', r);
    ws.once('error', j);
  });
  let nextId = 0;
  const pending = new Map();
  const rpc = (method, params) =>
    new Promise((resolveCall, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error('CDP timeout: ' + method));
      }, 90000);
      pending.set(id, { resolve: resolveCall, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const response = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  inspect = evaluate;
  ws.on('message', (data) => {
    const m = JSON.parse(data);
    if (pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      clearTimeout(p.timer);
      m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
    if (m.method === 'Runtime.bindingCalled' && m.params.name === 'voiceHostCall') {
      const call = JSON.parse(m.params.payload);
      Promise.resolve()
        .then(() => {
          if (call.method === 'status') return voice.status();
          if (call.method === 'create') return voice.create(owner, call.input);
          if (call.method === 'ready') return voice.ready(owner, call.input);
          if (call.method === 'read') return voice.read(owner, call.input);
          if (call.method === 'utterance') return voice.utterance(owner, call.input.id, call.input.value);
          if (call.method === 'stop') return voice.stop(owner, call.input.id, call.input.cancel);
          throw Error('unsupported probe operation');
        })
        .then(
          (value) => evaluate(`window.voiceResolve(${call.id},${JSON.stringify(value)},null)`),
          (error) => evaluate(`window.voiceResolve(${call.id},null,${JSON.stringify(String(error))})`)
        )
        .catch(() => {});
    }
  });
  await rpc('Runtime.addBinding', { name: 'voiceHostCall' });
  await evaluate(code);
  await evaluate(`(async()=>{window.voicePending=new Map();window.voiceNextId=0;window.voiceResolve=(id,value,error)=>{const p=voicePending.get(id);voicePending.delete(id);if(p){error?p.reject(Error(error)):p.resolve(value);}};
 window.host=(method,input)=>new Promise((resolve,reject)=>{const id=++voiceNextId;voicePending.set(id,{resolve,reject});voiceHostCall(JSON.stringify({id,method,input}));});
 window.voiceApi={status:()=>host('status'),create:input=>host('create',input),ready:id=>host('ready',id),read:id=>host('read',id),utterance:(id,value)=>host('utterance',{id,value}),stop:(id,cancel)=>host('stop',{id,cancel})};
 window.context=new AudioContext();await context.resume();window.destination=context.createMediaStreamDestination();
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>destination.stream},configurable:true});
 window.nativePeer=RTCPeerConnection;window.probePeers=[];window.RTCPeerConnection=class extends nativePeer{constructor(...args){super(...args);probePeers.push(this);}};
 window.voiceRaw=[];window.voiceDraft='已有草稿：';window.voiceView={};
 window.makeController=()=>new VoiceProbe.VoiceController(${JSON.stringify(conversationId)},voiceApi,(event,fail)=>new VoiceProbe.BrowserVoiceMedia(value=>{voiceRaw.push(value);event(value);},fail),text=>{voiceDraft=text;},view=>{voiceView=view;});window.controller=makeController();return true;})()`);
  async function say(text) {
    const file = join(directory, 'speech-' + Date.now() + '.wav');
    execFileSync(
      '/usr/bin/say',
      ['-v', 'Tingting', '-o', file, '--file-format=WAVE', '--data-format=LEI16@24000', text],
      { timeout: 20000 }
    );
    const encoded = readFileSync(file).toString('base64');
    await evaluate(
      `(async()=>{const b=Uint8Array.from(atob(${JSON.stringify(encoded)}),c=>c.charCodeAt(0));const audio=await context.decodeAudioData(b.buffer);const source=context.createBufferSource();source.buffer=audio;source.connect(destination);source.start();return audio.duration;})()`
    );
  }
  const before = commands.send(owner, conversationId, {
    requestKey: 'voice-acceptance-before',
    employeeId,
    text: '记住本次测试的项目暗号是青鹭七三九。不要使用工具，只回复已记住。',
    execution: { coreId: 'codex', model: execution.model, reasoningEffort: 'low' },
  });
  await until(() => ['completed', 'failed', 'blocked'].includes(work.getTask(before.taskId).status));
  assert.equal(work.getTask(before.taskId).status, 'completed');
  const initialRuns = db.prepare('SELECT count(*) AS n FROM task_runs').get().n;
  console.log('Checking production dictation controller');
  await evaluate(
    `controller.start('dictation',voiceDraft,voiceDraft.length,voiceDraft.length,null).then(()=>true)`
  );
  assert.equal(await evaluate('voiceView.state'), 'listening', JSON.stringify(await evaluate('voiceView')));
  await say('这是语音输入测试，编号是七百三十一。');
  await until(async () => /七百三十一|731/.test(await evaluate('voiceDraft')), 45000);
  await evaluate('controller.stop().then(()=>true)');
  evidence.dictatedDraft = await evaluate('voiceDraft');
  evidence.checks.dictationDidNotCreateWork =
    db.prepare('SELECT count(*) AS n FROM task_runs').get().n === initialRuns;
  assert.equal(evidence.checks.dictationDidNotCreateWork, true);
  console.log('Checking production call and original employee Thread');
  await evaluate(
    `window.destination=context.createMediaStreamDestination();window.voiceRaw=[];window.controller=makeController();controller.start('call',voiceDraft,0,0,${JSON.stringify({ id: employeeId, name: '语音测试负责人', execution: { coreId: 'codex', model: execution.model, reasoningEffort: 'low' } })}).then(()=>true)`
  );
  await say('请告诉我刚才约定的项目暗号是什么？只回复暗号。');
  await until(async () => !!(await evaluate('voiceView.lastReply')), 90000);
  evidence.employeeReply = await evaluate('voiceView.lastReply');
  assert.match(evidence.employeeReply, /青鹭|七三九|739/);
  evidence.checks.originalEmployeeThreadReused =
    evidence.nativeInputs.length === 2 && !!evidence.nativeInputs[1].nativeSessionId;
  assert.equal(evidence.checks.originalEmployeeThreadReused, true);
  await until(
    async () =>
      (await evaluate("voiceRaw.filter(e=>e.type==='turn.done'&&e.turn?.role==='assistant')")).some((e) =>
        /青鹭|七三九|739/.test(e.turn.transcript)
      ),
    45000
  );
  evidence.voiceReplies = await evaluate(
    "voiceRaw.filter(e=>e.type==='turn.done'&&e.turn?.role==='assistant').map(e=>e.turn.transcript)"
  );
  evidence.checks.voiceReturnedEmployeeFact = evidence.voiceReplies.some((text) =>
    /青鹭|七三九|739/.test(text)
  );
  assert.equal(evidence.checks.voiceReturnedEmployeeFact, true);
  await evaluate('controller.stop().then(()=>true)');
  evidence.checks.onlyAcceptedBusinessRuns =
    db.prepare('SELECT count(*) AS n FROM task_runs').get().n === initialRuns + 1;
  assert.equal(evidence.checks.onlyAcceptedBusinessRuns, true);
  evidence.checks.callPreservedDraft = (await evaluate('voiceDraft')) === evidence.dictatedDraft;
  assert.equal(evidence.checks.callPreservedDraft, true);
  evidence.checks.singleSharedProcess = native.runtimeStatus().processCount === 1;
  assert.equal(evidence.checks.singleSharedProcess, true);
  const receipts = readdirSync(join(directory, 'voice-input', 'records')).map(name => JSON.parse(readFileSync(join(directory, 'voice-input', 'records', name), 'utf8')));
  evidence.checks.voiceReusedTaskServer = receipts.every(record => record.timingsMs?.process_reused !== undefined && record.timingsMs?.process_spawned === undefined);
  assert.equal(evidence.checks.voiceReusedTaskServer, true);
  evidence.success = true;
  save();
  console.log(JSON.stringify(evidence.checks, null, 2));
} catch (error) {
  if (inspect) {
    try {
      evidence.browser = await inspect(
        `(async()=>({draft:window.voiceDraft,view:window.voiceView,events:window.voiceRaw,peers:await Promise.all((window.probePeers??[]).map(async p=>({state:p.connectionState,dataChannel:p.sctp?.state,stats:Array.from((await p.getStats()).values()).filter(x=>x.type==='outbound-rtp'||x.type==='media-source')})))}))()`
      );
    } catch {}
  }
  evidence.error = String(error?.stack ?? error).replace(/Bearer\s+\S+|eyJ[\w.-]{20,}/g, '[redacted]');
  process.exitCode = 1;
  console.error(evidence.error);
} finally {
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          id: 999999,
          method: 'Runtime.evaluate',
          params: { expression: 'controller?.dispose();true' },
        })
      );
    }
  } catch {}
  await voice?.close();
  await runner?.stop();
  ws?.close();
  chrome?.kill('SIGTERM');
  db?.close();
  evidence.finishedAt = new Date().toISOString();
  save();
  console.log('Evidence: ' + resolve(directory, 'result.json'));
}
