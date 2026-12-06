import {createReadStream} from 'node:fs';
import {writeFile,stat,readFile,unlink,mkdir,copyFile,rename} from 'node:fs/promises';
import {join,isAbsolute,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {run} from './process.mjs';

export async function source(path){
  if(typeof path!=='string'||!isAbsolute(path))throw new Error('输入必须是本轮获准的绝对文件路径');
  if(!(await stat(path)).isFile())throw new Error('输入必须是普通文件');
  const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);
  return {path,sha256:hash.digest('hex')};
}
const number=value=>Number.isFinite(Number(value))?Number(value):null;
const rate=value=>{const [a,b]=String(value??'').split('/').map(Number);return b?a/b:null;};
export async function probe(path,binaries){
  return (await probeMedia(path,binaries)).analysis;
}
async function probeMedia(path,binaries){
  const {stdout}=await run(binaries.ffprobe,['-v','error','-show_format','-show_streams','-of','json',path]);
  const p=JSON.parse(stdout),video=p.streams?.find(s=>s.codec_type==='video'&&s.disposition?.attached_pic!==1),audio=p.streams?.find(s=>s.codec_type==='audio');
  if(!video&&!audio)throw new Error('没有可检查的图像、视频或音频流');
  const analysis={durationSeconds:number(p.format?.duration??video?.duration??audio?.duration),format:p.format?.format_name,
    video:video?{streamIndex:video.index,width:video.width,height:video.height,durationSeconds:number(video.duration),startSeconds:number(video.start_time),frameRate:rate(video.avg_frame_rate??video.r_frame_rate),codec:video.codec_name,pixelFormat:video.pix_fmt,rotation:number(video.side_data_list?.find(s=>s.rotation!==undefined)?.rotation??video.tags?.rotate??0)}:null,
    audio:audio?{streamIndex:audio.index,codec:audio.codec_name,channels:audio.channels,startSeconds:number(audio.start_time),durationSeconds:number(audio.duration),sampleRate:number(audio.sample_rate),channelLayout:audio.channel_layout??null}:null};
  return {analysis,formatStartSeconds:number(p.format?.start_time),formatDurationSeconds:number(p.format?.duration)};
}
async function requireNewOutput(path){
  const exists=await stat(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  if(exists)throw new Error('输出路径已存在，不覆盖：'+path);
}
function keys(input,allowed){if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))throw new Error('输入字段无效');}
export async function inspect(input,{binaries,outputDirectory}){
  keys(input,['path','frameTimes','extractAudio','audioRange','contactSheet','thumbnailMaxEdge']);
  if(input.contactSheet!==undefined&&typeof input.contactSheet!=='boolean')throw new Error('contactSheet 必须为布尔值');
  const thumbEdge=input.thumbnailMaxEdge===undefined?null:boundedInt(input.thumbnailMaxEdge,768,64,2048,'thumbnailMaxEdge');
  const original=await source(input.path);
  const {analysis,formatStartSeconds,formatDurationSeconds}=await probeMedia(input.path,binaries);
  let times=input.frameTimes??[];
  if(input.frameTimes===undefined&&input.contactSheet){
    const video=analysis.video;
    // FFmpeg normalizes timestamps against the container start, which may precede the video stream.
    const origin=formatStartSeconds??0;
    const start=Math.max(0,(video?.startSeconds??origin)-origin);
    const end=video?.durationSeconds>0
      ? Math.min(start+video.durationSeconds,formatDurationSeconds??Infinity)
      : analysis.durationSeconds;
    if(!video||!Number.isFinite(end)||end<=start)throw new Error('自动抽帧需要有效视频时长');
    const count=Math.min(60,Math.ceil(end-start)+1);
    const last=Math.max(start,end-0.000001);
    // A request at zero selects the first video frame without rounding the stream start to a frame timestamp.
    times=Array.from(new Set(Array.from({length:count},(_,i)=>i===0?0:start+(last-start)*i/(count-1))));
  }else if(!Array.isArray(times)||times.length>60||times.some(t=>!Number.isFinite(t)||t<0||!analysis.video||!analysis.durationSeconds||t>=analysis.durationSeconds)){
    throw new Error('frameTimes 必须是实际视频时长内的秒数，最多 60 个');
  }
  if(input.extractAudio!==undefined&&typeof input.extractAudio!=='boolean')throw new Error('extractAudio 必须是布尔值');
  if(input.extractAudio&&!analysis.audio)throw new Error('输入没有音轨，不能提取音频');
  const audioRange=input.audioRange===undefined?null:checkedRange(input.audioRange,analysis.audio?.durationSeconds??analysis.durationSeconds);
  if(audioRange&&!input.extractAudio)throw new Error('audioRange 仅用于 extractAudio');
  if((input.contactSheet||thumbEdge)&&!times.length)throw new Error('关键帧总览/缩略图需要 frameTimes');
  const frames=[],derivativeWarnings=[];
  let lastFrameIndex=null;
  for(const [i,requestedSeconds] of times.entries()){
    const path=join(outputDirectory,`frame-${String(i+1).padStart(3,'0')}.png`);
    await requireNewOutput(path);
    const extract=async filter=>{
      const {stderr}=await run(binaries.ffmpeg,['-hide_banner','-nostdin','-n','-i',input.path,'-map',`0:${analysis.video.streamIndex}`,'-vf',`${filter},showinfo`,'-frames:v','1','-fps_mode','vfr',path]);
      return number(/\bpts_time:([\d.eE+-]+)/.exec(stderr)?.[1]);
    };
    let actualSeconds=await extract(`select=gte(t\\,${requestedSeconds})`),selection='at-or-after';
    if(actualSeconds===null){
      // A legal time can fall after the last presentation timestamp. Decode/count only on this boundary path.
      // Do not estimate the timestamp from frame rate or container duration.
      if(lastFrameIndex===null){
        const {stdout}=await run(binaries.ffprobe,['-v','error','-select_streams',String(analysis.video.streamIndex),'-count_frames','-show_entries','stream=nb_read_frames','-of','json',input.path]);
        const count=Number(JSON.parse(stdout).streams?.[0]?.nb_read_frames);
        if(!Number.isSafeInteger(count)||count<1)throw new Error('未取得真实尾帧索引');
        lastFrameIndex=count-1;
      }
      // The first command may have produced an empty file; never overwrite a real frame.
      const empty=await stat(path).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      if(empty){if(empty.size!==0)throw new Error('抽帧文件存在但无法确认真实时间');await unlink(path);}
      actualSeconds=await extract(`select=eq(n\\,${lastFrameIndex})`);selection='last-frame-fallback';
    }
    if(actualSeconds===null)throw new Error('未取得实际帧时间；不将请求时间冒充实际时间');
    frames.push({requestedSeconds,actualSeconds,...await source(path),...(selection==='last-frame-fallback'?{selection}:{})});
  }
  // The newly extracted original is shared by both derivative operations; probe it once.
  const originals=new Map();
  const getOriginal=async frame=>{
    if(!originals.has(frame.path))originals.set(frame.path,{path:frame.path,sha256:frame.sha256,analysis:await probe(frame.path,binaries)});
    return originals.get(frame.path);
  };
  if(thumbEdge)for(const [i,frame] of frames.entries()){
    try{frame.thumbnail=await makeThumbnail(await getOriginal(frame),thumbEdge,{binaries,outputDirectory},`thumbnail-${String(i+1).padStart(3,'0')}.jpg`);}
    catch(error){if(error.code==='MEDIA_CANCELLED')throw error;derivativeWarnings.push({kind:'thumbnail',framePath:frame.path,requestedSeconds:frame.requestedSeconds,error:error.message});}
  }
  let contactSheet=null;
  if(input.contactSheet)try{
    for(const frame of frames)await getOriginal(frame);
    contactSheet=await composeImagesInternal({images:frames.map(f=>({path:f.path,label:`${f.actualSeconds.toFixed(3)}s`})),thumbnails:false},{binaries,outputDirectory},originals);
  }catch(error){if(error.code==='MEDIA_CANCELLED')throw error;derivativeWarnings.push({kind:'contactSheet',error:error.message});}
  let audio=null;
  if(input.extractAudio){
    const path=join(outputDirectory,'audio.wav');
    await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n','-i',input.path,'-map',`0:${analysis.audio.streamIndex}`,'-vn',...(audioRange?['-af',`asetpts=PTS-STARTPTS,atrim=start=${audioRange.startSeconds}:end=${audioRange.endSeconds},asetpts=PTS-STARTPTS`]:[]),'-c:a','pcm_s16le',path]);
    audio={...await source(path),analysis:await probe(path,binaries),...(audioRange?{sourceRange:audioRange}:{})};
    if(audioRange&&Math.abs(audio.analysis.durationSeconds-(audioRange.endSeconds-audioRange.startSeconds))>0.05)throw new Error('音频区间导出时长不符');
  }
  if((await source(input.path)).sha256!==original.sha256)throw new Error('检查期间输入文件改变，请重新取得准确版本');
  return {source:original,analysis,frames,audio,...(contactSheet?{contactSheet}:{}),...(derivativeWarnings.length?{derivativeWarnings}:{}),coverage:{metadata:true,frameTimes:frames.map(f=>f.actualSeconds),audioExtracted:!!audio,viewed:false,listened:false}};
}
function checkedRange(range,available){
  keys(range,['startSeconds','endSeconds']);
  const {startSeconds,endSeconds}=range;
  if(!Number.isFinite(startSeconds)||!Number.isFinite(endSeconds)||startSeconds<0||endSeconds<=startSeconds||!Number.isFinite(available)||endSeconds>available+0.000001)throw new Error('取用区间必须在实际媒体时长内，且结束晚于起点');
  return {startSeconds,endSeconds};
}
export async function assemble(input,context){
  if(input?.segments===undefined)return assembleWhole(input,context);
  return assembleRanges(input,context);
}
async function assembleWhole(input,{binaries,outputDirectory}){
  keys(input,['paths','audioPolicy']);
  if(!Array.isArray(input.paths)||input.paths.length<2||input.paths.length>100)throw new Error('paths 需要 2 至 100 个有序视频路径');
  const audioPolicy=input.audioPolicy??'preserve';if(!['preserve','mute'].includes(audioPolicy))throw new Error('audioPolicy 必须是 preserve 或 mute');
  const segments=[];let startSeconds=0;
  for(const path of input.paths){
    const s=await source(path),analysis=await probe(path,binaries);
    if(!analysis.video||!(analysis.durationSeconds>0))throw new Error('每段必须是具有明确时长的视频');
    const first=segments[0]?.analysis;
    if(first){
      if(['width','height','rotation','frameRate'].some(k=>first.video[k]!==analysis.video[k]))throw new Error('分辨率、方向或帧率不同；需要明确的规范化方案');
      if(audioPolicy==='preserve'&&(!!first.audio!==!!analysis.audio||first.audio&&['channels','sampleRate','channelLayout'].some(k=>first.audio[k]!==analysis.audio[k])))throw new Error('源音轨布局不一致；需要明确的声音处理方案');
    }
    segments.push({...s,analysis,startSeconds,durationSeconds:analysis.durationSeconds});startSeconds+=analysis.durationSeconds;
  }
  const preserve=audioPolicy==='preserve'&&!!segments[0].analysis.audio;
  const inputs=segments.flatMap(s=>['-i',s.path]);
  const streams=segments.map((s,i)=>`[${i}:${s.analysis.video.streamIndex}]setpts=PTS-STARTPTS[v${i}];${preserve?`[${i}:${s.analysis.audio.streamIndex}]asetpts=PTS-STARTPTS[a${i}];`:''}`).join('');
  const order=segments.map((_,i)=>`[v${i}]${preserve?`[a${i}]`:''}`).join('');
  const filter=streams+order+`concat=n=${segments.length}:v=1:a=${preserve?1:0}[v]${preserve?'[a]':''}`;
  const path=join(outputDirectory,'assembled.mp4');
  await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n',...inputs,'-filter_complex',filter,'-map','[v]',...(preserve?['-map','[a]','-c:a','aac']:['-an']),'-c:v','libx264','-crf','18','-preset','medium','-movflags','+faststart',path],{timeoutMs:0});
  for(const segment of segments)if((await source(segment.path)).sha256!==segment.sha256)throw new Error('导出期间源视频改变');
  const analysis=await probe(path,binaries);
  if(Math.abs(analysis.durationSeconds-startSeconds)>Math.max(0.3,segments.length*0.05)||preserve&&!analysis.audio)throw new Error('导出时长或音轨校验失败');
  return {segments,audioPolicy,output:{...await source(path),analysis},coverage:{exportVerified:true,viewed:false,listened:false}};
}

async function assembleRanges(input,{binaries,outputDirectory}){
  keys(input,['paths','segments','audioPolicy']);
  if((input.paths===undefined)===(input.segments===undefined))throw new Error('paths 与 segments 必须且只能指定一种');
  const ranged=input.segments!==undefined, list=ranged?input.segments:input.paths;
  if(!Array.isArray(list)||list.length<(ranged?1:2)||list.length>100)throw new Error('paths 需要 2–100 段，segments 需要 1–100 段');
  const audioPolicy=input.audioPolicy??'preserve';if(!['preserve','mute'].includes(audioPolicy))throw new Error('audioPolicy 必须是 preserve 或 mute');
  const segments=[];let startSeconds=0;
  for(const item of list){
    if(ranged)keys(item,['path','startSeconds','endSeconds']);
    const path=ranged?item.path:item;
    const s=await source(path),analysis=await probe(path,binaries);
    const available=analysis.video?.durationSeconds??analysis.durationSeconds;
    if(!analysis.video||!(available>0))throw new Error('每段必须是具有明确时长的视频');
    const requestedRange=checkedRange({startSeconds:item.startSeconds,endSeconds:item.endSeconds},available);
    const fps=analysis.video.frameRate;if(!(fps>0))throw new Error('区间拼接需要可确定的帧率');
    const frame=1/fps;
    // Technical timestamp inspection only; no pixel or sound interpretation.
    const {stdout}=await run(binaries.ffprobe,['-v','error','-select_streams',String(analysis.video.streamIndex),'-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',path]);
    const pts=JSON.parse(stdout).frames.map(x=>Number(x.best_effort_timestamp_time));
    if(!pts.length||pts.some((t,i)=>!Number.isFinite(t)||Math.abs(t-pts[0]-i*frame)>0.002)||Math.abs(pts.length*frame-available)>0.002)throw new Error('区间拼接暂仅支持时间戳规则的定帧率视频；请先明确规范化');
    const startFrame=Math.round(requestedRange.startSeconds*fps),endFrame=Math.round(requestedRange.endSeconds*fps);
    if(endFrame<=startFrame||endFrame>pts.length)throw new Error('取用区间在帧边界对齐后为空或超界');
    const range={startSeconds:startFrame/fps,endSeconds:endFrame/fps};
    const durationSeconds=(endFrame-startFrame)/fps;
    if(audioPolicy==='preserve'&&analysis.audio&&Math.abs((analysis.audio.startSeconds??0)-(analysis.video.startSeconds??0))>0.001)throw new Error('源音视频起点不同；区间拼接需先明确同步方案');
    const first=segments[0]?.analysis;
    if(first){
      if(['width','height','rotation','frameRate'].some(k=>first.video[k]!==analysis.video[k]))throw new Error('分辨率、方向或帧率不同；需要明确的规范化方案');
      if(audioPolicy==='preserve'&&(!!first.audio!==!!analysis.audio||first.audio&&['channels','sampleRate','channelLayout'].some(k=>first.audio[k]!==analysis.audio[k])))throw new Error('源音轨布局不一致；需要明确的声音处理方案');
    }
    if(audioPolicy==='preserve'&&analysis.audio&&Number.isFinite(analysis.audio.durationSeconds)&&analysis.audio.durationSeconds+Math.max(frame,0.05)<range.endSeconds)throw new Error('所选范围超过原声音轨长度；需明确声音处理方案');
    segments.push({...s,analysis,startSeconds,durationSeconds,requestedRange,sourceRange:range,startFrame,endFrame});startSeconds+=durationSeconds;
  }
  const preserve=audioPolicy==='preserve'&&!!segments[0].analysis.audio;
  const inputs=segments.flatMap(s=>['-i',s.path]);
  const streams=segments.map((s,i)=>{
    const {startSeconds:a,endSeconds:b}=s.sourceRange;
    return `[${i}:${s.analysis.video.streamIndex}]setpts=PTS-STARTPTS,trim=start_frame=${s.startFrame}:end_frame=${s.endFrame},setpts=PTS-STARTPTS[v${i}];${preserve?`[${i}:${s.analysis.audio.streamIndex}]asetpts=PTS-STARTPTS,atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,apad,atrim=duration=${s.durationSeconds}[a${i}];`:''}`;
  }).join('');
  const order=segments.map((_,i)=>`[v${i}]${preserve?`[a${i}]`:''}`).join('');
  const filter=streams+order+`concat=n=${segments.length}:v=1:a=${preserve?1:0}[v]${preserve?'[a]':''}`;
  const path=join(outputDirectory,'assembled.mp4');
  await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n',...inputs,'-filter_complex',filter,'-map','[v]',...(preserve?['-map','[a]','-c:a','aac']:['-an']),'-c:v','libx264','-crf','18','-preset','medium','-movflags','+faststart',path],{timeoutMs:0});
  for(const segment of segments)if((await source(segment.path)).sha256!==segment.sha256)throw new Error('导出期间源视频改变');
  const analysis=await probe(path,binaries);
  const tolerance=Math.max(0.05,1/segments[0].analysis.video.frameRate+0.02);
  if(!analysis.video||Math.abs(analysis.durationSeconds-startSeconds)>tolerance||Math.abs((analysis.video.durationSeconds??analysis.durationSeconds)-startSeconds)>tolerance||preserve&&!analysis.audio||!preserve&&analysis.audio)throw new Error('导出时长或音轨校验失败');
  return {segments,audioPolicy,plannedDurationSeconds:startSeconds,output:{...await source(path),analysis},coverage:{exportVerified:true,viewed:false,listened:false}};
}

// Place completed music cues on the adopted picture timeline; leave picture packets unchanged.
export async function mixBgm(input,context){return mixTracks(input,context,false);}
export async function mixAudio(input,context){return mixTracks(input,context,true);}
async function mixTracks(input,{binaries,outputDirectory},audioEdit){
  keys(input,['videoPath','tracks']);
  if(!Array.isArray(input.tracks)||input.tracks.length<1||input.tracks.length>100)throw new Error('tracks 需要 1 至 100 首配乐区间');
  const video={...await source(input.videoPath),analysis:await probe(input.videoPath,binaries)};
  const duration=video.analysis.video?.durationSeconds??video.analysis.durationSeconds;
  if(!video.analysis.video||!Number.isFinite(duration)||duration<=0)throw new Error('需要具有明确时长的成片或粗剪视频');
  const seconds=(v,name,min=0)=>{if(!Number.isFinite(v)||v<min||v>86400)throw new Error(`${name} 无效`);return Math.round(v*1000)/1000;};
  const tracks=[];
  for(const t of input.tracks){
    keys(t,['path','startSeconds','durationSeconds','sourceStartSeconds','gain','fadeSeconds',...(audioEdit?['mode']:[])]);
    const startSeconds=seconds(t.startSeconds,'startSeconds'),durationSeconds=seconds(t.durationSeconds,'durationSeconds',0.001),sourceStartSeconds=seconds(t.sourceStartSeconds??0,'sourceStartSeconds');
    const mode=audioEdit?t.mode:undefined;
    if(audioEdit&&!['mix','replace'].includes(mode))throw new Error('mix-audio 每条轨道必须明确 mode 为 mix 或 replace');
    const gain=t.gain??(audioEdit?1:0.2);
    if(!Number.isFinite(gain)||gain<0||gain>1)throw new Error('gain 必须为 0 至 1 的线性音量');
    const fadeSeconds=seconds(t.fadeSeconds??(audioEdit?0:Math.min(0.15,Math.floor(durationSeconds*500)/1000)),'fadeSeconds');
    if(fadeSeconds>durationSeconds/2+0.00001)throw new Error('淡入淡出各自时长不能超过配乐区间的一半');
    const track={...await source(t.path),analysis:await probe(t.path,binaries)};
    const available=track.analysis.audio?.durationSeconds??track.analysis.durationSeconds;
    if(!track.analysis.audio||!(available>0))throw new Error('配乐必须含有明确时长的音轨');
    if(startSeconds+durationSeconds>duration+0.001||sourceStartSeconds+durationSeconds>available+0.001)throw new Error('配乐取用区间超出视频或源音乐实际时长');
    tracks.push({...track,startSeconds,durationSeconds,sourceStartSeconds,gain,fadeSeconds,...(audioEdit?{mode}:{})});
  }
  const fmt='aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
  const base=video.analysis.audio?`[0:${video.analysis.audio.streamIndex}]aresample=48000:async=1:first_pts=0,${fmt},apad,atrim=duration=${duration}[base]`:`anullsrc=r=48000:cl=stereo,atrim=duration=${duration},${fmt}[base]`;
  const replacements=tracks.filter(t=>t.mode==='replace').sort((a,b)=>a.startSeconds-b.startSeconds);
  for(let i=1;i<replacements.length;i++)if(replacements[i].startSeconds<replacements[i-1].startSeconds+replacements[i-1].durationSeconds-0.000001)throw new Error('replace 区间不得重叠');
  const filters=[base];
  if(replacements.length){
    const gate=replacements.map(t=>`(1-gte(t,${t.startSeconds})*lt(t,${t.startSeconds+t.durationSeconds}))`).join('*');
    filters.push(`[base]aeval=exprs='val(0)*${gate}|val(1)*${gate}':channel_layout=stereo[editbase]`);
  }
  for(const [i,t] of tracks.entries()){
    const d=t.durationSeconds, f=t.fadeSeconds;
    filters.push(`[${i+1}:${t.analysis.audio.streamIndex}]asetpts=PTS-STARTPTS,atrim=start=${t.sourceStartSeconds}:duration=${d},asetpts=PTS-STARTPTS,${fmt},volume=${t.gain}${f?`,afade=t=in:st=0:d=${f},afade=t=out:st=${(d-f).toFixed(3)}:d=${f}`:''},adelay=${Math.round(t.startSeconds*1000)}:all=1[m${i}]`);
  }
  filters.push(`[${replacements.length?'editbase':'base'}]${tracks.map((_,i)=>`[m${i}]`).join('')}amix=inputs=${tracks.length+1}:duration=first:normalize=0,alimiter=limit=0.95:level=false:latency=true,atrim=duration=${duration}[mixed]`);
  const path=join(outputDirectory,audioEdit?'with-audio.mp4':'with-bgm.mp4');
  await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n','-i',video.path,...tracks.flatMap(t=>['-i',t.path]),'-filter_complex',filters.join(';'),'-map',`0:${video.analysis.video.streamIndex}`,'-map','[mixed]','-c:v','copy','-c:a','aac','-ac','2','-channel_layout','stereo','-b:a','192k','-movflags','+faststart',path],{timeoutMs:0});
  for(const item of [video,...tracks])if((await source(item.path)).sha256!==item.sha256)throw new Error('混音期间源媒体改变');
  const analysis=await probe(path,binaries);
  if(!analysis.video||!analysis.audio||Math.abs((analysis.video.durationSeconds??analysis.durationSeconds)-duration)>0.1||Math.abs(analysis.durationSeconds-duration)>0.2)throw new Error('混音输出画面、音轨或时长校验失败');
  return {video,tracks,originalAudioPreserved:!!video.analysis.audio&&!replacements.length,...(audioEdit?{replacedRanges:replacements.map(t=>({startSeconds:t.startSeconds,endSeconds:t.startSeconds+t.durationSeconds}))}:{}),output:{...await source(path),analysis},coverage:{exportVerified:true,viewed:false,listened:false}};
}

// Lightweight, deterministic image derivatives. No host fonts, Python or extra runtime dependencies.
const GLYPHS={
 '0':'01110/10001/10011/10101/11001/10001/01110','1':'00100/01100/00100/00100/00100/00100/01110','2':'01110/10001/00001/00010/00100/01000/11111','3':'11110/00001/00001/01110/00001/00001/11110','4':'00010/00110/01010/10010/11111/00010/00010','5':'11111/10000/10000/11110/00001/00001/11110','6':'01110/10000/10000/11110/10001/10001/01110','7':'11111/00001/00010/00100/01000/01000/01000','8':'01110/10001/10001/01110/10001/10001/01110','9':'01110/10001/10001/01111/00001/00001/01110',
 A:'01110/10001/10001/11111/10001/10001/10001',B:'11110/10001/10001/11110/10001/10001/11110',C:'01111/10000/10000/10000/10000/10000/01111',D:'11110/10001/10001/10001/10001/10001/11110',E:'11111/10000/10000/11110/10000/10000/11111',F:'11111/10000/10000/11110/10000/10000/10000',G:'01111/10000/10000/10111/10001/10001/01111',H:'10001/10001/10001/11111/10001/10001/10001',I:'01110/00100/00100/00100/00100/00100/01110',J:'00111/00010/00010/00010/00010/10010/01100',K:'10001/10010/10100/11000/10100/10010/10001',L:'10000/10000/10000/10000/10000/10000/11111',M:'10001/11011/10101/10101/10001/10001/10001',N:'10001/11001/10101/10011/10001/10001/10001',O:'01110/10001/10001/10001/10001/10001/01110',P:'11110/10001/10001/11110/10000/10000/10000',Q:'01110/10001/10001/10001/10101/10010/01101',R:'11110/10001/10001/11110/10100/10010/10001',S:'01111/10000/10000/01110/00001/00001/11110',T:'11111/00100/00100/00100/00100/00100/00100',U:'10001/10001/10001/10001/10001/10001/01110',V:'10001/10001/10001/10001/10001/01010/00100',W:'10001/10001/10001/10101/10101/11011/10001',X:'10001/10001/01010/00100/01010/10001/10001',Y:'10001/10001/01010/00100/00100/00100/00100',Z:'11111/00001/00010/00100/01000/10000/11111','-':'00000/00000/00000/11111/00000/00000/00000','.':'00000/00000/00000/00000/00000/00110/00110',':':'00000/00110/00110/00000/00110/00110/00000','_':'00000/00000/00000/00000/00000/00000/11111','/':'00001/00001/00010/00100/01000/10000/10000'};
function boundedInt(value, fallback, min, max, name){const n=value===undefined?fallback:value;if(!Number.isInteger(n)||n<min||n>max)throw new Error(`${name} 必须为 ${min}–${max} 的整数`);return n;}
async function imageSource(path,binaries){
  const original=await source(path);
  if(!/\.(png|jpe?g|webp|bmp|tiff?|gif)$/i.test(path))throw new Error('仅支持 PNG/JPEG/WebP/BMP/TIFF/GIF 图片路径');
  const analysis=await probe(path,binaries);
  if(!analysis.video?.width||!analysis.video?.height||analysis.audio)throw new Error('输入必须为可解码图片');
  return {...original,analysis};
}
const imageArgs=(path,stream)=>['-hide_banner','-v','error','-nostdin','-n','-i',path,'-map',`0:${stream}`,'-frames:v','1'];
async function makeThumbnail(original,maxEdge,context,name){
  const path=join(context.outputDirectory,name),cacheDir=join(dirname(context.outputDirectory),'.media-thumbnail-cache');
  const key=`v1-${original.sha256}-${maxEdge}`,cachePath=join(cacheDir,key+'.jpg');
  await requireNewOutput(path);
  const validate=async p=>{const a=await probe(p,context.binaries);if(!a.video?.width||!a.video?.height||Math.max(a.video.width,a.video.height)>maxEdge)throw new Error('缩略图尺寸核验失败');return a;};
  let cacheHit=false;
  try{await validate(cachePath);await copyFile(cachePath,path,1);cacheHit=true;}catch(error){if(error.code==='MEDIA_CANCELLED')throw error;}
  if(!cacheHit){
    await renderThumbnail(original,maxEdge,context,name);
    // Cache is optional; atomic publication avoids exposing partially written files.
    const temporary=join(cacheDir,key+'-'+randomUUID()+'.tmp');
    try{await mkdir(cacheDir,{recursive:true});await copyFile(path,temporary,1);await rename(temporary,cachePath);}catch{}finally{await unlink(temporary).catch(()=>{});}
  }
  if((await source(original.path)).sha256!==original.sha256)throw new Error('处理期间源图片改变');
  return {...await source(path),analysis:await validate(path),cacheHit};
}
async function renderThumbnail(original,maxEdge,context,name){
  const {binaries,outputDirectory}=context,path=join(outputDirectory,name);
  await requireNewOutput(path);
  await run(binaries.ffmpeg,[...imageArgs(original.path,original.analysis.video.streamIndex),'-vf',`scale=w='min(${maxEdge},iw)':h='min(${maxEdge},ih)':force_original_aspect_ratio=decrease,setsar=1`,'-c:v','mjpeg','-q:v','3','-threads','1',path]);
  const analysis=await probe(path,binaries);
  if(!analysis.video?.width||!analysis.video?.height||Math.max(analysis.video.width,analysis.video.height)>maxEdge)throw new Error('缩略图尺寸核验失败');
  if((await source(original.path)).sha256!==original.sha256)throw new Error('处理期间源图片改变');
  return {...await source(path),analysis};
}
export async function thumbnail(input,context){
  keys(input,['paths','maxEdge']);
  if(!Array.isArray(input.paths)||input.paths.length<1||input.paths.length>200)throw new Error('paths 需要 1–200 张图片');
  const maxEdge=boundedInt(input.maxEdge,768,64,2048,'maxEdge'),images=[];
  for(const [i,p] of input.paths.entries()){
    const original=await imageSource(p,context.binaries);
    images.push({source:original,thumbnail:await makeThumbnail(original,maxEdge,context,`thumbnail-${String(i+1).padStart(3,'0')}.jpg`)});
  }
  return {images,maxEdge,coverage:{viewed:false,listened:false}};
}
function drawLabel(buffer,width,height,x,y,text,scale,maxChars){
  for(const [i,ch] of [...text.slice(0,maxChars)].entries()){
    const rows=GLYPHS[ch]?.split('/');if(!rows)continue;
    for(let r=0;r<7;r++)for(let c=0;c<5;c++)if(rows[r][c]==='1')for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
      const px=x+i*6*scale+c*scale+dx,py=y+r*scale+dy;if(px>=width||py>=height)continue;
      const at=(py*width+px)*3;buffer[at]=buffer[at+1]=buffer[at+2]=240;
    }
  }
}
export async function composeImages(input,context){return composeImagesInternal(input,context);}
async function composeImagesInternal(input,context,prepared=new Map()){
  keys(input,['images','columns','maxEdge','pageSize','thumbnails','thumbnailMaxEdge']);
  if(!Array.isArray(input.images)||input.images.length<1||input.images.length>1000)throw new Error('images 需要 1–1000 张图片');
  const maxEdge=boundedInt(input.maxEdge,3072,256,4096,'maxEdge');
  const requested=boundedInt(input.pageSize,16,1,25,'pageSize');
  const columns=input.columns===undefined?undefined:boundedInt(input.columns,4,1,5,'columns');
  if(input.thumbnails!==undefined&&typeof input.thumbnails!=='boolean')throw new Error('thumbnails 必须为布尔值');
  const thumbEdge=boundedInt(input.thumbnailMaxEdge,768,64,2048,'thumbnailMaxEdge');
  for(const item of input.images){const spec=typeof item==='string'?{path:item}:item;keys(spec,['path','label']);if(spec.label!==undefined&&(typeof spec.label!=='string'||spec.label.length>200))throw new Error('label 必须为不超过 200 字符的文本');if(!prepared.has(spec.path))prepared.set(spec.path,await imageSource(spec.path,context.binaries));}
  const pages=[],images=[];
  // Small canvases reduce density rather than produce unreadable cells. At most five rows and columns.
  const maxGrid=Math.max(1,Math.min(5,Math.floor((maxEdge-4)/86)));
  const useColumns=columns===undefined?undefined:Math.min(columns,maxGrid);
  const pageSize=Math.min(requested,(useColumns??maxGrid)*maxGrid);
  for(let offset=0;offset<input.images.length;offset+=pageSize){
    const subset=input.images.slice(offset,offset+pageSize),p=await composePage({images:subset,columns:useColumns??(maxGrid<5?Math.min(maxGrid,Math.max(Math.ceil(subset.length/maxGrid),Math.ceil(Math.sqrt(subset.length)))):undefined),maxEdge},context,prepared,offset,pages.length+1);
    for(const entry of p.images){if(input.thumbnails!==false)entry.thumbnail=await makeThumbnail(entry.source,thumbEdge,context,`thumbnail-${String(entry.index).padStart(4,'0')}.jpg`);images.push(entry);}
    pages.push({pageIndex:pages.length+1,firstIndex:offset+1,lastIndex:offset+subset.length,layout:p.layout,output:p.output});
  }
  for(const original of prepared.values())if((await source(original.path)).sha256!==original.sha256)throw new Error('聚合期间源图片改变');
  return {images,pages,pageSize, ...(pages.length===1?{layout:pages[0].layout,output:pages[0].output}:{}),coverage:{viewed:false,listened:false}};
}
async function composePage(input,context,prepared,offset,pageIndex){
  const {binaries,outputDirectory}=context,n=input.images.length,maxEdge=boundedInt(input.maxEdge,3072,256,4096,'maxEdge');
  const ratios=input.images.map(item=>{const a=prepared.get(typeof item==='string'?item:item.path).analysis.video;return a.width/a.height;}).sort((a,b)=>a-b);
  const ratio=Math.max(.5,Math.min(2,ratios[Math.floor(n/2)]));
  const columns=input.columns===undefined?Math.min(5,n,Math.max(Math.ceil(n/5),Math.round(Math.sqrt(n/ratio)))):Math.min(n,input.columns),rows=Math.ceil(n/columns);
  const gap=4,labelHeight=22;
  const cellWidth=2*Math.floor(Math.min(640,(maxEdge-gap*(columns+1))/columns)/2);
  const cellHeight=2*Math.floor(Math.min(Math.round(cellWidth/ratio),Math.floor((maxEdge-gap*(rows+1))/rows)-labelHeight)/2);
  if(cellWidth<64||cellHeight<36)throw new Error('布局过密，请增加 maxEdge 或减少列/图片数量');
  const width=columns*cellWidth+(columns+1)*gap,height=rows*(cellHeight+labelHeight)+(rows+1)*gap;
  const rgb=Buffer.alloc(width*height*3,25),entries=[];
  for(const [i,item] of input.images.entries()){
    const spec=typeof item==='string'?{path:item}:item;keys(spec,['path','label']);
    if(spec.label!==undefined&&(typeof spec.label!=='string'||spec.label.length>200))throw new Error('label 必须为不超过 200 字符的文本');
    const original=prepared.get(spec.path)??await imageSource(spec.path,binaries),tmp=join(outputDirectory,`tile-${offset+i+1}.rgb`);
    try{
      await run(binaries.ffmpeg,[...imageArgs(original.path,original.analysis.video.streamIndex),'-vf',`scale=${cellWidth}:${cellHeight}:force_original_aspect_ratio=decrease,pad=${cellWidth}:${cellHeight}:(ow-iw)/2:(oh-ih)/2:color=0x191919,setsar=1,format=rgb24`,'-c:v','rawvideo','-threads','1','-f','rawvideo',tmp]);
      const tile=await readFile(tmp);if(tile.length!==cellWidth*cellHeight*3)throw new Error('聚合单元图像尺寸不符');
      const x=gap+(i%columns)*(cellWidth+gap),y=gap+Math.floor(i/columns)*(cellHeight+labelHeight+gap);
      for(let line=0;line<cellHeight;line++)tile.copy(rgb,((y+line)*width+x)*3,line*cellWidth*3,(line+1)*cellWidth*3);
      const label=spec.label??'',ascii=label.toUpperCase().replace(/[^A-Z0-9 .:_/\-]/g,' ').replace(/ +/g,' ').trim();
      const scale=cellWidth>=240?2:1,displayLabel=(`${String(offset+i+1).padStart(2,'0')} ${ascii}`).trim().slice(0,Math.floor((cellWidth-8)/(6*scale)));
      drawLabel(rgb,width,height,x+4,y+cellHeight+3,displayLabel,scale,displayLabel.length);
      if((await source(original.path)).sha256!==original.sha256)throw new Error('聚合期间源图片改变');
      entries.push({index:offset+i+1,pageIndex,label,displayLabel,source:original,cell:{x,y,width:cellWidth,height:cellHeight}});
    }finally{await unlink(tmp).catch(()=>{});}
  }
  const raw=join(outputDirectory,`contact-sheet-${pageIndex}.rgb`),path=join(outputDirectory,pageIndex===1?'contact-sheet.jpg':`contact-sheet-${pageIndex}.jpg`);
  await requireNewOutput(path);
  try{
    await writeFile(raw,rgb,{flag:'wx'});
    await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n','-f','rawvideo','-pixel_format','rgb24','-video_size',`${width}x${height}`,'-i',raw,'-frames:v','1','-c:v','mjpeg','-q:v','3','-threads','1',path]);
  }finally{await unlink(raw).catch(()=>{});}
  const analysis=await probe(path,binaries);
  if(analysis.video?.width!==width||analysis.video?.height!==height)throw new Error('聚合图尺寸核验失败');
  return {images:entries,layout:{columns,rows,width,height},output:{...await source(path),analysis},coverage:{viewed:false,listened:false}};
}
