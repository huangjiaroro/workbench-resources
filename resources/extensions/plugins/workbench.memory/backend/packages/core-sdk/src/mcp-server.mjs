import { ToolArgumentError } from './workbench-tools.ts';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import {compactRuntimePaths, expandRuntimePaths} from './runtime-paths.ts';

const binding = process.env.WORKBENCH_TOOL_BINDING;
const allowlist = process.env.WORKBENCH_TOOL_ALLOWLIST?.split(',');
if (!binding || !isAbsolute(binding)) process.exit(2);
const closed = () => {
  try { return JSON.parse(readFileSync(binding, 'utf8')).closed === true; }
  catch { return false; }
};
if (closed()) process.exit(0);
// Unsubscribing a Codex thread has a vendor grace period. Release its owned
// bridge immediately without terminating the shared App Server or other threads.
setInterval(() => { if (closed()) process.exit(0); }, 1000).unref();

let advertisedCatalog;
const send = value => process.stdout.write(`${JSON.stringify(value)}\n`);


createInterface({ input: process.stdin }).on('line', async line => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  if (request.id === undefined) return;
  const reply = result => send({ jsonrpc: '2.0', id: request.id, result });
  const fail = message => send({ jsonrpc: '2.0', id: request.id,
    error: { code: -32602, message } });
  if (request.method === 'initialize') {
    reply({ protocolVersion: request.params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {listChanged:true} }, serverInfo: {
        name: 'zero-point-workbench', version: '0.1.0' } });
    return;
  }
  if (request.method === 'ping') { reply({}); return; }
  if (!['tools/list','tools/call'].includes(request.method)) {fail('Unknown Workbench method'); return;}
  let stage = 'binding', httpStatus;
  try {
    // Capture synchronously before any await. An in-flight old request must never
    // pick up the next turn's token after an asynchronous network operation.
    const { port, token, pathRoots } = JSON.parse(readFileSync(binding, 'utf8'));
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535 ||
        !/^[a-f0-9]{64}$/.test(token ?? '')) throw new Error('No active Workbench turn');
    stage = 'request';
    const catalog=await fetch(`http://127.0.0.1:${port}/v1/core-tools`,{headers:{authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(30_000)});
    stage = 'response';
    httpStatus = catalog.status;
    const manifest=await catalog.json();
    if(!catalog.ok){
      if((catalog.status===401||catalog.status===403)&&manifest?.code==='tool_session_inactive')stage='binding';
      throw Error('Workbench tool catalog unavailable');
    }
    if(!Array.isArray(manifest?.tools)||manifest.tools.some(tool=>!tool||typeof tool.name!=='string'))throw Error('Invalid Workbench tool catalog');
    const tools=manifest.tools.filter(tool=>!allowlist||allowlist.includes(tool.name));
    httpStatus=undefined;
    const currentCatalog=JSON.stringify(tools);
    if(request.method==='tools/list'){advertisedCatalog=currentCatalog;reply({tools});return;}
    if(advertisedCatalog!==undefined&&advertisedCatalog!==currentCatalog){send({jsonrpc:'2.0',method:'notifications/tools/list_changed'});fail('Workbench tool definitions changed; read tools/list before the next call.');return;}
    advertisedCatalog=currentCatalog;
    if(!tools.some(tool=>tool.name===request.params?.name)){
      reply({content:[{type:'text',text:JSON.stringify(new ToolArgumentError(String(request.params?.name??''),['Unknown Workbench tool'],undefined,tools))}],isError:true});return;
    }
    stage = 'arguments';
    const supplied = request.params.arguments ?? {};
    // read_file resolves paths on the host so an invalid path only fails its own batch item.
    // Platform RPC carries opaque business JSON, not native file references. Do not disclose the host
    // directory when an untrusted document or third-party form mentions a WB_* placeholder.
    const opaqueExtension = ['list_extension_services','call_extension_tool','read_extension_skill'].includes(request.params.name);
    const args = pathRoots && !opaqueExtension && request.params.name !== 'read_file' ? expandRuntimePaths(supplied,pathRoots) : supplied;
    stage = 'request';
    const body = JSON.stringify({ name: request.params.name, arguments: args });
    const response = request.params.name === 'run_windows_command'
      ? await (await import('./platform/windows/mcp-command.mjs')).requestWindowsCommand(port, token, body)
      : await fetch(`http://127.0.0.1:${port}/v1/core-tools`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`,
        'content-type': 'application/json' },
      body,
      // A fork investigation may run for its own 180 second limit; a shorter bridge timeout would lose its result.
      signal: AbortSignal.timeout(request.params.name==='hub_manage'?120_000:request.params.name==='fork_session'?190_000:30_000),
    });
    stage = 'response';
    httpStatus = response.status;
    const result = await response.json();
    if (!response.ok) {
      result.httpStatus = httpStatus;
      result.nextAction ??= result.code === 'tool_session_inactive'
        ? 'This tool lease is no longer active. Stop using it; Workbench prepares the binding at the next safe Run. Do not copy or reuse an old token.'
        : 'Read error, code and the current tool schema. HTTP 403 alone does not distinguish permission denial from a business-state rejection. Correct the reported cause within the original assignment; do not switch accounts, take over specialist work or blindly resubmit an uncertain operation.';
    }
    reply({ content: [{ type: 'text', text: JSON.stringify(pathRoots && !opaqueExtension ? compactRuntimePaths(result,pathRoots) : result) }],
      isError: !response.ok || (request.params.name === 'run_windows_command' && result.result?.status !== 'completed') });
  } catch (error) {

    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const code = stage === 'binding' ? 'no_active_workbench_turn'
      : stage === 'arguments' ? 'invalid_runtime_path'
      : timeout ? 'tool_request_timeout'
      : stage === 'response' ? 'invalid_tool_response' : 'tool_connection_failed';
    const errors = {
      no_active_workbench_turn: 'No active Workbench turn: the current tool binding is missing, unreadable or invalid.',
      invalid_runtime_path: 'A runtime path could not be resolved against this Run’s roots.',
      tool_request_timeout: 'Workbench tool request timed out before a complete response was received.',
      invalid_tool_response: 'Workbench returned an unreadable JSON response.',
      tool_connection_failed: 'Could not complete the connection to the Workbench daemon.',
    };
    if(request.method==='tools/list'){fail(errors[code]);return;}
    const cause = error?.cause?.code ?? error?.code;
    const transportCode = ['ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENOTFOUND','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(cause) ? cause : undefined;
    const nextAction = stage === 'binding'
      ? 'Stop using this binding. Workbench prepares a fresh binding at the next safe Run; do not recover tokens from old files or logs.'
      : stage === 'arguments'
        ? 'Use the current Run’s available roots and exact supplied file paths; correct the path and continue the intended operation.'
        : 'Check that Workbench is running and read the original task or operation receipt. A timeout, connection failure or unreadable response does not prove the action was not executed. For side effects, query the existing task, operationId or jobId before any resubmission; keep the original stable key and never retry automatically.';
    reply({ content: [{ type: 'text', text: JSON.stringify({ code, error: errors[code], httpStatus, transportCode, nextAction }) }], isError: true });
  }
});
