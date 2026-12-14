import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {workbench} from './workbench';
import {VoiceController,idleVoiceView,voicePhaseLabels} from './voice-controller';
import {BridgeVoiceMedia} from './voice-media';
import type {VoiceMode} from '../../shared/voice-input';
import './style.css';
function App(){
 const [data,setData]=useState<any>(workbench.data??{}),[view,setView]=useState(idleVoiceView),controller=useRef<VoiceController|null>(null),starting=useRef(false),mic=useRef<HTMLButtonElement>(null),call=useRef<HTMLButtonElement>(null),cancelButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  let queue=Promise.resolve();const draft=(op:string,input:unknown={})=>{queue=queue.then(()=>workbench.composer(op,input)).catch(e=>setView(v=>({...v,error:true,notice:String(e)})));};
  const api={status:()=>workbench.call('status'),create:(input:unknown)=>workbench.call('create',input),ready:(id:string)=>workbench.call('ready',{id}),read:(id:string)=>workbench.call('read',{id}),utterance:(id:string,input:unknown)=>workbench.call('utterance',{id,...input as object}),stop:(id:string,cancel:boolean)=>workbench.call('stop',{id,cancel})};
  const c=new VoiceController(workbench.context.conversationId,api,(event,fail)=>new BridgeVoiceMedia(event,fail),text=>draft('replace',{text}),next=>{setView(next);if(next.state==='idle')queueMicrotask(()=>draft('release'));},caret=>draft('focus',{caret}));controller.current=c;
  const off=workbench.onData(setData),cancel=workbench.on('composer.cancel',()=>void c.cancel());
  const shortcut=(key:string)=>(key==='F5'?mic:call).current?.click();
  const f5=workbench.on('composer.shortcut.F5',()=>shortcut('F5')),f6=workbench.on('composer.shortcut.F6',()=>shortcut('F6'));
  const local=(e:KeyboardEvent)=>{if(!['Escape','F5','F6'].includes(e.key)||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;if(e.key==='Escape'){if(cancelButton.current){e.preventDefault();cancelButton.current.click();}return;}e.preventDefault();shortcut(e.key);};window.addEventListener('keydown',local);
  return()=>{off();cancel();f5();f6();window.removeEventListener('keydown',local);controller.current=null;void c.dispose();};
 },[]);
 async function start(mode:VoiceMode){if(starting.current||controller.current?.active)return;starting.current=true;try{const s=await workbench.composer(mode==='dictation'?'acquire':'snapshot');await controller.current?.start(mode,s.text,s.start,s.end,s.recipient);}catch(e){setView(v=>({...v,error:true,notice:String(e)}));await workbench.composer('release');}finally{starting.current=false;}}
 const voice={view,start,stop:()=>controller.current?.stop(),cancel:()=>controller.current?.cancel(),mute:()=>controller.current?.mute(),interrupt:()=>controller.current?.interrupt()};
 const voiceActive=view.state!=='idle',recording=voiceActive&&view.mode==='dictation',calling=voiceActive&&view.mode==='call';
 const busy=!!data.busy,recipient=data.recipient,recipientIssue=data.recipientIssue,configurationPending=data.configurationPending,issue=data.issue||data.mediaIssue;
 const callIssue=recording?'请先停止语音输入':busy?'当前操作处理中，请稍后再试':!recipient?'请选择当前对话的负责人或员工':recipientIssue||issue;
 const voiceStarting=view.phase?voicePhaseLabels[view.phase]+'…':'准备语音…';
 return <section aria-label="语音输入与通话">        {<div className="chat-voice-controls">
          {voiceActive && <span className="chat-voice-timer" role="status">{voice.view.state==='starting'?voiceStarting:voice.view.state==='stopping'?'结束中…':`${voice.view.seconds}s`}</span>}
          {recording && <button ref={cancelButton} type="button" className="chat-voice-cancel" aria-label="取消录音" title="取消录音并恢复原草稿 · Esc" onClick={()=>void voice.cancel()}>取消</button>}
          <button ref={mic} aria-keyshortcuts="F5" type="button" className={`chat-voice-button ${recording?'active':''}`} aria-label={recording?'停止录音':'开始语音输入'}
            title={recording?'停止录音并保留文字':'语音转写到草稿，编辑后手动发送'}
            disabled={recording?voice.view.state!=='listening':voiceActive||busy} onClick={()=>{void(recording?voice.stop():voice.start('dictation'));}}>
            {recording?<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor"/></svg>:<svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><rect x="7" y="2" width="6" height="11" rx="3"/><path d="M4 9v1a6 6 0 0 0 12 0V9M10 16v2m-3 0h6"/></svg>}
          </button>
          <button ref={call} aria-keyshortcuts="F6" type="button" className={`chat-voice-button ${calling?'active':''}`} aria-label={calling?'结束语音通话':'开始语音通话'}
            title={calling?'挂断通话，已接受的工作继续执行':callIssue?`无法开始语音通话：${callIssue}`:'与当前负责人或员工通话，说完后自动发送'}
            disabled={calling?voice.view.state==='stopping':voiceActive||busy||!recipient||!!recipientIssue||configurationPending||!!issue}
            onClick={()=>{void(calling?voice.stop():voice.start('call'));}}>
            <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2H2v3c0 7.2 5.8 13 13 13h3v-3l-4-2-2 2a12 12 0 0 1-7-7l2-2z"/></svg>
          </button>
        </div>}
    {calling && <div className="chat-voice-call" role="region" aria-label="实时语音通话">
      <div className="chat-voice-call-header"><strong>与 {voice.view.recipient} 通话</strong><span role="status">{voice.view.state==='starting'?voiceStarting:voice.view.speaking?'正在播报':voice.view.muted?'麦克风已静音':'正在听 · 说完后自动发送'}</span>
        <button type="button" onClick={()=>void voice.mute()} aria-label={voice.view.muted?'取消麦克风静音':'麦克风静音'} disabled={voice.view.state!=='listening'}>{voice.view.muted?'取消静音':'静音'}</button>
        <button type="button" onClick={()=>void voice.interrupt()} disabled={!voice.view.speaking}>停止播报</button></div>
      {voice.view.lastUser && <p><small>你</small>{voice.view.lastUser}</p>}
      {voice.view.lastReply && <p><small>{voice.view.recipient}</small>{voice.view.lastReply}</p>}
    </div>}
    {recording && <div className="chat-voice-notice" role="status">{voice.view.state==='starting'?voiceStarting+'准备完成前不会发送麦克风声音':voice.view.state==='stopping'?'正在确认最后一段文字…':'正在录音，停止后可编辑草稿并发送'}</div>}
    {voice.view.notice && <div className={`chat-voice-notice ${voice.view.error?'error':''}`} role={voice.view.error?'alert':'status'}>{voice.view.notice}</div>}
    {!voiceActive && voice.view.error && voice.view.mode==='call' && voice.view.lastUser && <div className="chat-voice-notice">最后一句：{voice.view.lastUser}</div>}
{!voiceActive&&issue&&<p role="status">{issue}</p>}</section>;
}
createRoot(document.getElementById('root')!).render(<App/>);
