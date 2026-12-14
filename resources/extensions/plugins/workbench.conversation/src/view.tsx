import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {TeamConversation} from '@workbench/conversation-ui/TeamConversation';
import {ChatComposer} from '@workbench/conversation-ui/ChatComposer';
import '@workbench/conversation-ui/Conversation.css';
import {readingKey,rememberReading,notifyLocalConversationSend} from '@workbench/conversation-ui/reading-position';
import './view.css';
const root=createRoot(document.getElementById('conversation')!);
const bridge=(window as any).workbench;
let model:any,editor:any;const invoke=(name:string,args:unknown[])=>bridge.viewCommand(name,args.map(x=>x===undefined?null:x));
function Editor({model}:{model:any}){
 const [error,fail]=useState(''),[draft,setDraft]=useState(model.state.value);
 const ref=useRef<HTMLTextAreaElement>(null),pending=useRef<string[]>([]),last=useRef(model.state.value);
 useLayoutEffect(()=>{const value=model.state.value;if(value===last.current)return;last.current=value;
   const i=pending.current.lastIndexOf(value);if(i>=0){pending.current.splice(0,i+1);if(pending.current.length)return;}else pending.current=[];setDraft(value);
 },[model.state.value]);
 useLayoutEffect(()=>{if(Number.isInteger(model.focus)){ref.current?.focus();ref.current?.setSelectionRange(model.focus,model.focus);}},[model.serial]);
 useEffect(()=>{const el=ref.current;if(!el)return;const range=()=>{void invoke('editor.selection',[el.selectionStart,el.selectionEnd]).catch((e:Error)=>fail(e.message));};el.addEventListener('select',range);el.addEventListener('keyup',range);el.addEventListener('pointerup',range);return()=>{el.removeEventListener('select',range);el.removeEventListener('keyup',range);el.removeEventListener('pointerup',range);};},[]);
 const handlers=Object.fromEntries(model.commands.map((name:string)=>[name,(...args:unknown[])=>invoke('editor.'+name,args).catch((e:Error)=>fail(e.message))]));
 return <>{error&&<p role="alert">{error}</p>}<ChatComposer {...model.state} {...handlers} inputRef={ref} value={draft}
 onChange={(text:string)=>{setDraft(text);pending.current.push(text);void handlers.onChange(text);}}
 onSend={()=>void handlers.onSubmit()} onSubmit={(event:React.FormEvent)=>{event.preventDefault();void handlers.onSubmit();}}
 onAttach={handlers.onAttach?(files:File[])=>bridge.attachFiles(files).catch((e:Error)=>fail(e.message)):undefined}/></>;
}
let lastConversation='',readingTask=0,point:any;function saveReading(value:any){point=value;if(!readingTask)readingTask=window.setTimeout(()=>{readingTask=0;void invoke('reading',[point]).catch(()=>{});},35);}
function render(){if(!model)return;const {state,commands}=model,handlers=Object.fromEntries(commands.map((name:string)=>[name,(...args:unknown[])=>invoke(name,args)]));
 if(lastConversation!==state.conversationId){lastConversation=state.conversationId;if(model.reading)rememberReading(readingKey(state.readingScope,state.conversationId),model.reading);}
 root.render(<TeamConversation onReadingPosition={saveReading} key={state.conversationId} {...state} {...handlers}>{editor?<Editor model={editor}/>:null}</TeamConversation>);}
bridge.on('conversation.goLive',()=>{if(model)notifyLocalConversationSend(model.state.readingScope,model.state.conversationId);});bridge.on('conversation.editor',(next:any)=>{editor=next;render();});bridge.onData((next:any)=>{model=next;render();});
