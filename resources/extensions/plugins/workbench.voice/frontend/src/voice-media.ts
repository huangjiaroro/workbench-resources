import {workbench} from './workbench';
export interface VoiceMedia {offer():Promise<string>;connect(answer:string):Promise<void>;capture():Promise<void>;mute(muted:boolean):void;output(enabled:boolean):void;send(event:Record<string,unknown>):void;close():void}
export class BridgeVoiceMedia implements VoiceMedia {
 #id='';#closed=false;#queue=Promise.resolve();#off:(()=>void)[]=[];
 constructor(event:(event:Record<string,any>)=>void,private fail:(message:string)=>void){
  this.#off=[workbench.on('rtc.event',p=>{if(p.id===this.#id&&!this.#closed)event(p.event);}),workbench.on('rtc.error',p=>{if(p.id===this.#id&&!this.#closed)fail(p.error);})];
 }
 async offer(){const r=await workbench.rtc('open',{channel:'oai-events'});this.#id=r.id;if(this.#closed){await workbench.rtc('close',{id:r.id});throw Error('语音连接已取消');}return r.offer;}
 async connect(answer:string){await this.#queue;await workbench.rtc('answer',{id:this.#id,answer});}
 async capture(){await this.#queue;await workbench.rtc('capture',{id:this.#id});}
 #send(op:string,input:Record<string,unknown>){this.#queue=this.#queue.then(()=>workbench.rtc(op,{id:this.#id,...input})).catch(e=>{if(!this.#closed)this.fail(String(e));});}
 mute(muted:boolean){this.#send('mute',{muted});}
 output(enabled:boolean){this.#send('output',{enabled});}
 send(event:Record<string,unknown>){this.#send('send',{event});}
 close(){if(this.#closed)return;this.#closed=true;for(const off of this.#off)off();if(this.#id){this.#send('send',{event:{type:'session.close'}});this.#send('close',{});}}
}
