(() => {
 'use strict';
 const assets=window.PixelStudioWebMAssets||{}, states=new Map();
 const leisure=new Set(['reading','coffee','noodles']), seated=new Set(['typing','seated-idle','think','sleepy','stretch','yawn','nod']);
 let refresh=()=>{},tick=0;
 function load(fn){refresh=fn||refresh;}
 function release(c){c.video.pause();c.video.removeAttribute('src');c.video.load();}
 function state(member){const id=member.employee.id,key=`character-${String(member.appearance+1).padStart(2,'0')}`;let s=states.get(id);if(s&&s.key!==key){for(const c of s.clips.values())release(c);states.delete(id);s=null;}if(!s){s={key,asset:assets[key],clips:new Map(),used:tick,current:null,pending:null,target:null,lastUse:0};states.set(id,s);}s.used=tick;return s;}
 function get(s,name){const data=s.asset?.actions?.[name];if(!data)return null;let c=s.clips.get(name);if(c){c.used=tick;return c;}
  const v=document.createElement('video');v.muted=true;v.defaultMuted=true;v.playsInline=true;v.preload='auto';v.loop=data.loop;v.dataset.action=name;v.dataset.character=s.key;
  c={video:v,name,data,ready:false,failed:false,starting:false,used:tick};s.clips.set(name,c);
  v.addEventListener('loadeddata',()=>{try{const p=document.createElement('canvas');p.width=p.height=1;const g=p.getContext('2d');g.drawImage(v,0,0,1,1,0,0,1,1);c.ready=g.getImageData(0,0,1,1).data[3]<24;c.failed=!c.ready;}catch(_){c.failed=true;}refresh();},{once:true});
  v.addEventListener('error',()=>{c.failed=true;c.ready=false;v.pause();},{once:true});v.src=data.src;v.load();return c;
 }
 function desired(m,time,opts){if(opts.highFiveSide)return 'highfive';if(m.path.length)return 'walk';if(leisure.has(m.activity))return m.activity;if(m.activity!=='home')return 'idle';if(m.employee.status==='running')return 'typing';if(m.employee.status!=='idle')return 'seated-idle';const t=(time+(m.seed%17)*1.27)%32;return t<20?'seated-idle':t<24?'think':t<26?'stretch':t<28?'yawn':'sleepy';}
 function next(s,target){const c=s.current?.name;if(!c||c===target)return target;if(c.endsWith('-start'))return c.slice(0,-6)===target?target:target;if(c.endsWith('-end')||c==='stand-up'||c==='sit-down')return target;if(leisure.has(c)&&target!==c)return c+'-end';if(leisure.has(target)&&!leisure.has(c))return target+'-start';if(seated.has(c)&&target==='walk')return 'stand-up';if(c==='walk'&&seated.has(target))return 'sit-down';return target;}
 function play(c){if(!c.ready||c.failed||c.starting)return;if(!c.video.paused)return;c.starting=true;try{c.video.currentTime=0;Promise.resolve(c.video.play()).then(()=>{c.starting=false;}).catch(e=>{c.starting=false;if(e?.name!=='AbortError')c.failed=true;});}catch(_){c.starting=false;c.failed=true;}}
 function begin(){tick++;}
 function draw(ctx,m,x,y,height,animated,options={},time=0){if(!animated||document.hidden)return false;const s=state(m);if(!s.asset)return false;const target=desired(m,time,options);const changed=s.target!==target;s.target=target;let curr=s.current;
  // A running employee or an urgent handoff may interrupt a cosmetic leisure transition.
  const urgent=m.employee.status==='running'&&target==='typing'||target==='highfive';
  const finishing=curr&&!curr.data.loop&&!curr.video.ended&&!urgent&&!changed;
  if(!finishing){let name=next(s,target);if(curr&&curr.name===name&&curr.video.ended&&name!==target)name=target;
   if(curr?.name===target&&curr.video.ended){if(target==='highfive')name=target;else if(['stretch','yawn'].includes(target))name='seated-idle';}
   const want=get(s,name);s.pending=want;
   if(want&&want!==curr){if(want.failed){if(curr)curr.video.pause();s.current=null;return false;}play(want);if(want.ready&&!want.video.paused&&!want.starting&&!want.video.seeking){if(curr)curr.video.pause();s.current=curr=want;s.pending=null;}}
   else if(want===curr&&curr?.video.paused&&!curr.video.ended)play(curr);
  }
  if(!curr||curr.failed||curr.video.readyState<2)return false;
  // Prefetch the destination and likely next transitions. Only decoded current/pending clips play.
  if(curr.name!==target)get(s,target);else if(target==='typing'||target==='seated-idle')get(s,'stand-up');else if(target==='walk'){if(m.activity==='home')get(s,'sit-down');else if(leisure.has(m.activity))get(s,m.activity+'-start');else if(m.activity==='handoff')get(s,'highfive');}else if(leisure.has(target))get(s,target+'-end');
  const [w,h]=s.asset.canvas,[ax,ay]=s.asset.anchor,scale=height/s.asset.characterHeight;
  let mirror=options.highFiveSide===-1||target==='walk'&&m.vx<-.1;ctx.save();ctx.translate(x,y-(options.highFiveLift||0)*.6);if(mirror)ctx.scale(-1,1);ctx.drawImage(curr.video,-ax*scale,-ay*scale,w*scale,h*scale);ctx.restore();s.lastUse=tick;return true;
 }
 function end(){for(const [id,s] of states){if(s.used!==tick){for(const c of s.clips.values())c.video.pause();if(tick-s.used>90){for(const c of s.clips.values())release(c);states.delete(id);}continue;}for(const c of s.clips.values())if(c!==s.current&&c!==s.pending)c.video.pause();const keep=new Set([s.current,s.pending]);const idle=[...s.clips.values()].filter(c=>!keep.has(c)).sort((a,b)=>b.used-a.used);for(const c of idle.slice(3)){release(c);s.clips.delete(c.name);}}}
 function stop(){for(const s of states.values()){for(const c of s.clips.values())release(c);}states.clear();}
 function departureDelay(member){const s=states.get(member.employee.id),name=s?.current?.name;if(!name)return 0;const transition=leisure.has(name)?name+'-end':seated.has(name)?'stand-up':null;if(!transition)return 0;const clip=get(s,transition);return clip&&!clip.failed?clip.data.durationSeconds:0;}
 window.PixelStudioWebM=Object.freeze({load,draw,begin,end,stop,departureDelay});
})();
