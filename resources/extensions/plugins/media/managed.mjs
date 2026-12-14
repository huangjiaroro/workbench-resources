// Read bounded structural headers, never pass a model-supplied filename to a decoder.
export function activate(ctx){ctx.provide('media.managed',{media_header:(_,call)=>{
 const b=call.readInputAttachment(),dimensions=(format,width,height)=>{if(!width||!height)throw Error('无效尺寸');return {format,width,height,bytes:b.length};};
 if(b.length>=33&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR')return dimensions('png',b.readUInt32BE(16),b.readUInt32BE(20));
 if(b.length>4&&b.readUInt16BE(0)===0xffd8){for(let i=2;i+4<=b.length;){if(b[i++]!==255)break;while(b[i]===255)i++;const m=b[i++];if(m===0xda||m===0xd9||i+2>b.length)break;const n=b.readUInt16BE(i);if(n<2||i+n>b.length)break;if([192,193,194].includes(m)&&n>=8)return dimensions('jpeg',b.readUInt16BE(i+5),b.readUInt16BE(i+3));i+=n;}}
 if(b.length>=44&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WAVE'){
  let channels,sampleRate,rate,data;for(let i=12;i+8<=b.length;){const n=b.readUInt32LE(i+4),v=i+8;if(v+n>b.length)break;const k=b.toString('ascii',i,i+4);if(k==='fmt '&&n>=16&&b.readUInt16LE(v)===1){channels=b.readUInt16LE(v+2);sampleRate=b.readUInt32LE(v+4);rate=b.readUInt32LE(v+8);}if(k==='data')data=n;i=v+n+(n%2);}
  if(channels&&sampleRate&&rate&&data!==undefined)return {format:'wav-pcm',channels,sampleRate,durationSeconds:data/rate,bytes:b.length};
 }
 throw Error('仅支持有效 PNG、JPEG 或 PCM WAV 文件头；不会解码或执行附件。');
}});}
