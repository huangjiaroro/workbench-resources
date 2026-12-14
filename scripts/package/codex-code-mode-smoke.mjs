import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import http2 from 'node:http2';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Duplex} from 'node:stream';
import {fileURLToPath} from 'node:url';

function encodeVarint(value){
  let n=BigInt(value);
  const out=[];
  do{let byte=Number(n&0x7fn);n>>=7n;if(n>0n)byte|=0x80;out.push(byte);}while(n>0n);
  return Buffer.from(out);
}
const fieldVarint=(id,value)=>Buffer.concat([encodeVarint(BigInt(id)<<3n),encodeVarint(value)]);
const fieldBytes=(id,data)=>{
  const bytes=Buffer.isBuffer(data)?data:Buffer.from(String(data),'utf8');
  return Buffer.concat([encodeVarint((BigInt(id)<<3n)|2n),encodeVarint(bytes.length),bytes]);
};
const message=(...parts)=>Buffer.concat(parts.filter(Boolean));

function decodeVarint(buf,offset){
  let value=0n,shift=0n;
  while(offset<buf.length){
    const byte=buf[offset++];
    value|=BigInt(byte&0x7f)<<shift;
    if((byte&0x80)===0)return {value,offset};
    shift+=7n;
  }
  throw new Error('Truncated protobuf varint');
}
function decodeFields(buf){
  const fields=[];
  let offset=0;
  while(offset<buf.length){
    const tag=decodeVarint(buf,offset);offset=tag.offset;
    const id=Number(tag.value>>3n),wireType=Number(tag.value&7n);
    if(wireType===0){const val=decodeVarint(buf,offset);offset=val.offset;fields.push([id,0,val.value]);}
    else if(wireType===2){
      const len=decodeVarint(buf,offset);offset=len.offset;
      const end=offset+Number(len.value);
      fields.push([id,2,buf.subarray(offset,end)]);offset=end;
    }else if(wireType===1)offset+=8;
    else if(wireType===5)offset+=4;
    else throw new Error(`Unsupported protobuf wire type: ${wireType}`);
  }
  return fields;
}
const firstBytes=(fields,id)=>fields.find(([fid,t])=>fid===id&&t===2)?.[2];
const allBytes=(fields,id)=>fields.filter(([fid,t])=>fid===id&&t===2).map(([, ,v])=>v);

function frameGrpc(payload){
  const header=Buffer.alloc(5);
  header[0]=0;
  header.writeUInt32BE(payload.length,1);
  return Buffer.concat([header,payload]);
}

function createStdioTransport(child){
  const transport=new Duplex({
    read(){},
    write(chunk,_encoding,callback){
      if(!child.stdin.writable)return callback(new Error('codex-code-mode-host stdin closed'));
      if(!child.stdin.write(chunk))child.stdin.once('drain',callback);
      else callback();
    },
    final(callback){child.stdin.end(callback);},
  });
  child.stdout.on('data',chunk=>transport.push(chunk));
  child.stdout.on('end',()=>transport.push(null));
  for(const fn of ['setTimeout','setNoDelay','setKeepAlive','ref','unref'])transport[fn]=()=>transport;
  return transport;
}

function openGrpcStream(client,method,requestPayload,{endAfterSend=true,timeoutMs=15_000}={}){
  const stream=client.request({
    ':method':'POST',
    ':path':`/codex.code_mode.v1.CodeModeHost/${method}`,
    'content-type':'application/grpc',
    te:'trailers',
  });
  let status,grpcStatus,grpcMessage='',buffer=Buffer.alloc(0),closed=false;
  const queue=[],waiters=[];
  const notify=()=>{
    while(waiters.length){
      if(queue.length){waiters.shift().resolve({value:queue.shift(),done:false});}
      else if(closed){
        const waiter=waiters.shift();
        if(status!==undefined&&status!==200)waiter.reject(new Error(`gRPC ${method} HTTP ${status}`));
        else if(grpcStatus&&grpcStatus!=='0')waiter.reject(new Error(`gRPC ${method} failed (${grpcStatus}): ${decodeURIComponent(grpcMessage)}`));
        else waiter.resolve({value:undefined,done:true});
      }else break;
    }
  };
  stream.on('response',headers=>{status=Number(headers[':status']);if(headers['grpc-status'])grpcStatus=String(headers['grpc-status']);if(headers['grpc-message'])grpcMessage=String(headers['grpc-message']);});
  stream.on('trailers',headers=>{if(headers['grpc-status']!==undefined)grpcStatus=String(headers['grpc-status']);if(headers['grpc-message']!==undefined)grpcMessage=String(headers['grpc-message']);});
  stream.on('data',chunk=>{
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=5){
      const compressed=buffer[0],len=buffer.readUInt32BE(1);
      if(compressed!==0||len>4_000_000){stream.destroy(new Error(`Unexpected gRPC frame (${compressed}, ${len}) on ${method}`));return;}
      if(buffer.length<5+len)break;
      queue.push(buffer.subarray(5,5+len));
      buffer=buffer.subarray(5+len);
    }
    notify();
  });
  stream.on('end',()=>{closed=true;notify();});
  stream.on('error',error=>{closed=true;while(waiters.length)waiters.shift().reject(error);});
  stream.write(frameGrpc(requestPayload));
  if(endAfterSend)stream.end();
  const next=()=>new Promise((resolveNext,reject)=>{
    if(queue.length)return resolveNext({value:queue.shift(),done:false});
    if(closed){
      if(status!==undefined&&status!==200)return reject(new Error(`gRPC ${method} HTTP ${status}`));
      if(grpcStatus&&grpcStatus!=='0')return reject(new Error(`gRPC ${method} failed (${grpcStatus}): ${decodeURIComponent(grpcMessage)}`));
      return resolveNext({value:undefined,done:true});
    }
    const timer=setTimeout(()=>{const idx=waiters.indexOf(entry);if(idx>=0)waiters.splice(idx,1);reject(new Error(`gRPC ${method} timed out`));},timeoutMs);
    const entry={resolve:r=>{clearTimeout(timer);resolveNext(r);},reject:e=>{clearTimeout(timer);reject(e);}};
    waiters.push(entry);
  });
  return {stream,next};
}

async function unaryGrpc(client,method,requestPayload){
  const call=openGrpcStream(client,method,requestPayload,{endAfterSend:true});
  const first=await call.next();
  assert.equal(first.done,false,`Missing gRPC unary response for ${method}`);
  const end=await call.next();
  assert.equal(end.done,true,`Expected single gRPC unary response for ${method}`);
  return first.value;
}

// Exercise the real helper's gRPC IPC and nested tool dispatch without a model,
// account, network request, or access to the owner's files.
export async function codexCodeModeSmoke(command){
  const directory=mkdtempSync(join(tmpdir(),'workbench-code-mode-smoke-'));
  const marker='workbench-code-mode-read-passed';
  const file=join(directory,'probe.txt');writeFileSync(file,marker);
  const child=spawn(command,['--listen','grpc+stdio://'],{cwd:directory,stdio:['pipe','pipe','pipe'],
    windowsHide:true,env:{PATH:process.env.PATH,SYSTEMROOT:process.env.SYSTEMROOT,WINDIR:process.env.WINDIR,
      HOME:directory,USERPROFILE:directory,CODEX_HOME:directory,TMPDIR:directory,TEMP:directory,TMP:directory}});
  let stderr='';
  const fail=error=>{childError??=error;};
  let childError;
  const closed=new Promise(resolveClose=>child.once('close',code=>{
    fail(new Error(`Codex code-mode helper closed (${code}): ${stderr}`));resolveClose();
  }));
  child.once('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail);
  child.stderr.on('data',chunk=>{stderr=(stderr+String(chunk)).slice(-1000);});
  const transport=createStdioTransport(child);
  const client=http2.connect('http://127.0.0.1',{createConnection:()=>transport});
  client.on('error',fail);
  let sessionCall,toolStream,delegatedReads=0,toolLoop;
  try{
    sessionCall=openGrpcStream(client,'OpenSession',message(fieldVarint(5,0)),{endAfterSend:true});
    const openedEvent=await sessionCall.next();
    assert.equal(openedEvent.done,false,'OpenSession closed before SessionOpened');
    const opened=firstBytes(decodeFields(openedEvent.value),1);
    assert.ok(opened,'Missing SessionOpened event');
    const sessionId=firstBytes(decodeFields(opened),1)?.toString('utf8');
    assert.ok(sessionId,'Missing session_id in SessionOpened');

    toolStream=openGrpcStream(client,'SubscribeToToolCalls',message(fieldBytes(1,sessionId),fieldVarint(4,0)),{endAfterSend:true});
    toolLoop=(async()=>{
      for(;;){
        const item=await toolStream.next();
        if(item.done)break;
        const fields=decodeFields(item.value);
        if(firstBytes(fields,11)&&!firstBytes(fields,4))continue;
        const invocationId=firstBytes(fields,4)?.toString('utf8');
        const toolNameFields=decodeFields(firstBytes(fields,6)??Buffer.alloc(0));
        const toolName=firstBytes(toolNameFields,1)?.toString('utf8');
        const inputJson=JSON.parse((firstBytes(fields,8)??Buffer.from('{}')).toString('utf8'));
        assert.equal(toolName,'read_probe');
        assert.deepEqual(inputJson,{});
        delegatedReads++;
        await unaryGrpc(client,'CompleteToolCall',message(
          fieldBytes(1,sessionId),
          fieldBytes(2,invocationId),
          fieldBytes(3,fieldBytes(1,JSON.stringify(readFileSync(file,'utf8')))),
        ));
      }
    })();

    const toolDef=message(
      fieldBytes(1,'read_probe'),
      fieldBytes(2,fieldBytes(1,'read_probe')),
      fieldBytes(3,'Read the disposable packaging probe file.'),
      fieldVarint(4,1),
      fieldBytes(5,JSON.stringify({type:'object',properties:{},additionalProperties:false})),
    );
    const execStream=openGrpcStream(client,'Execute',message(
      fieldBytes(1,sessionId),
      fieldBytes(2,'workbench-package-exec'),
      fieldBytes(3,'package-read'),
      fieldBytes(4,'text(await tools.read_probe({}));'),
      fieldBytes(5,toolDef),
      fieldVarint(6,5000),
      fieldVarint(7,1000),
    ));
    let outcomeBytes;
    for(;;){
      const evt=await execStream.next();
      if(evt.done)break;
      const evtFields=decodeFields(evt.value);
      const outcome=firstBytes(evtFields,2);
      if(outcome)outcomeBytes=outcome;
    }
    assert.ok(outcomeBytes,'Codex code-mode Execute did not return ExecutionOutcome');
    let outcomeFields=decodeFields(outcomeBytes);
    if(firstBytes(outcomeFields,3)){
      const cellId=firstBytes(outcomeFields,1)?.toString('utf8');
      const waitBytes=await unaryGrpc(client,'Wait',message(
        fieldBytes(1,sessionId),
        fieldBytes(2,cellId),
        fieldBytes(3,'workbench-package-wait'),
        fieldVarint(4,5000),
      ));
      const waitFields=decodeFields(waitBytes);
      outcomeBytes=firstBytes(waitFields,1)??firstBytes(waitFields,2);
      assert.ok(outcomeBytes,'Codex code-mode Wait did not return ExecutionOutcome');
      outcomeFields=decodeFields(outcomeBytes);
    }
    const completed=firstBytes(outcomeFields,5);
    assert.ok(completed,'Codex code-mode probe did not complete');
    assert.equal(firstBytes(decodeFields(completed),1),undefined,'Codex code-mode probe returned error_text');
    const texts=allBytes(outcomeFields,2)
      .map(item=>firstBytes(decodeFields(item),1))
      .filter(Boolean)
      .map(textMsg=>firstBytes(decodeFields(textMsg),1)?.toString('utf8'))
      .filter(Boolean);
    assert.ok(texts.some(text=>text.includes(marker)),`Expected probe marker in Code Mode output, got ${JSON.stringify(texts)}`);
    assert.equal(delegatedReads,1);

    await unaryGrpc(client,'CloseSession',message(fieldBytes(1,sessionId)));
    toolStream.stream.close();
    sessionCall.stream.close();
    await toolLoop.catch(()=>{});
    if(childError&&stderr)throw childError;
    return {handshake:'passed',nestedToolRead:'passed',protocol:'grpc',modelCalls:0};
  }finally{
    toolStream?.stream.destroy();
    sessionCall?.stream.destroy();
    client.destroy();
    child.stdin.end();
    const kill=setTimeout(()=>child.kill('SIGKILL'),2000);
    try{await closed;}finally{clearTimeout(kill);rmSync(directory,{recursive:true,force:true});}
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw new Error('Provide the codex-code-mode-host executable path');
  console.log(JSON.stringify(await codexCodeModeSmoke(resolve(process.argv[2]))));
}
