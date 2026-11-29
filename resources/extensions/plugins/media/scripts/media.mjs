import {createReadStream} from 'node:fs';
import {writeFile,stat} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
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
  const {stdout}=await run(binaries.ffprobe,['-v','error','-show_format','-show_streams','-of','json',path]);
  const p=JSON.parse(stdout),video=p.streams?.find(s=>s.codec_type==='video'&&s.disposition?.attached_pic!==1),audio=p.streams?.find(s=>s.codec_type==='audio');
  if(!video&&!audio)throw new Error('没有可检查的图像、视频或音频流');
  return {durationSeconds:number(p.format?.duration??video?.duration??audio?.duration),format:p.format?.format_name,
    video:video?{streamIndex:video.index,width:video.width,height:video.height,durationSeconds:number(video.duration),startSeconds:number(video.start_time),frameRate:rate(video.avg_frame_rate??video.r_frame_rate),codec:video.codec_name,pixelFormat:video.pix_fmt,rotation:number(video.side_data_list?.find(s=>s.rotation!==undefined)?.rotation??video.tags?.rotate??0)}:null,
    audio:audio?{streamIndex:audio.index,codec:audio.codec_name,channels:audio.channels,startSeconds:number(audio.start_time),durationSeconds:number(audio.duration),sampleRate:number(audio.sample_rate),channelLayout:audio.channel_layout??null}:null};
}
function keys(input,allowed){if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))throw new Error('输入字段无效');}
export async function inspect(input,{binaries,outputDirectory}){
  keys(input,['path','frameTimes','extractAudio','audioRange']);
  const original=await source(input.path),analysis=await probe(input.path,binaries),times=input.frameTimes??[];
  if(!Array.isArray(times)||times.length>60||times.some(t=>!Number.isFinite(t)||t<0||!analysis.video||!analysis.durationSeconds||t>=analysis.durationSeconds))throw new Error('frameTimes 必须是实际视频时长内的秒数，最多 60 个');
  if(input.extractAudio!==undefined&&typeof input.extractAudio!=='boolean')throw new Error('extractAudio 必须是布尔值');
  if(input.extractAudio&&!analysis.audio)throw new Error('输入没有音轨，不能提取音频');
  const audioRange=input.audioRange===undefined?null:checkedRange(input.audioRange,analysis.audio?.durationSeconds??analysis.durationSeconds);
  if(audioRange&&!input.extractAudio)throw new Error('audioRange 仅用于 extractAudio');
  const frames=[];
  for(const [i,requestedSeconds] of times.entries()){
    const path=join(outputDirectory,`frame-${String(i+1).padStart(3,'0')}.png`);
    const {stderr}=await run(binaries.ffmpeg,['-hide_banner','-nostdin','-n','-i',input.path,'-map',`0:${analysis.video.streamIndex}`,'-vf',`select=gte(t\\,${requestedSeconds}),showinfo`,'-frames:v','1','-fps_mode','vfr',path]);
    const actualSeconds=number(/\bpts_time:([\d.eE+-]+)/.exec(stderr)?.[1]);
    if(actualSeconds===null)throw new Error('未取得实际帧时间；不将请求时间冒充实际时间');
    frames.push({requestedSeconds,actualSeconds,...await source(path)});
  }
  let audio=null;
  if(input.extractAudio){
    const path=join(outputDirectory,'audio.wav');
    await run(binaries.ffmpeg,['-hide_banner','-v','error','-nostdin','-n','-i',input.path,'-map',`0:${analysis.audio.streamIndex}`,'-vn',...(audioRange?['-af',`asetpts=PTS-STARTPTS,atrim=start=${audioRange.startSeconds}:end=${audioRange.endSeconds},asetpts=PTS-STARTPTS`]:[]),'-c:a','pcm_s16le',path]);
    audio={...await source(path),analysis:await probe(path,binaries),...(audioRange?{sourceRange:audioRange}:{})};
    if(audioRange&&Math.abs(audio.analysis.durationSeconds-(audioRange.endSeconds-audioRange.startSeconds))>0.05)throw new Error('音频区间导出时长不符');
  }
  if((await source(input.path)).sha256!==original.sha256)throw new Error('检查期间输入文件改变，请重新取得准确版本');
  return {source:original,analysis,frames,audio,coverage:{metadata:true,frameTimes:frames.map(f=>f.actualSeconds),audioExtracted:!!audio,viewed:false,listened:false}};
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
