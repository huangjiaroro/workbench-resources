export type VoiceConnectionStage =
  | 'process_spawned'
  | 'process_reused'
  | 'initialized'
  | 'account_read'
  | 'thread_created'
  | 'thread_reused'
  | 'realtime_requested'
  | 'realtime_rpc_returned'
  | 'sdp_received'
  | 'detach_requested'
  | 'detach_rpc_returned'
  | 'thread_released'
  | 'process_closed';

export interface VoiceConnector {
  connect(offer: string,instructions:string): Promise<string>;
  detach(): Promise<void>;
  close(): Promise<void>;
  isCurrent?(): boolean;
}

export interface VoiceRuntime {retireChangedAccount():Promise<void>;close():Promise<void>}
export interface VoiceProvider {
  status(command:string,directory:string):{available:boolean;version:string|null;error:string|null};
  createRuntime(runtimeRoot:string):VoiceRuntime;
  createConnector(command:string,directory:string,trace:(stage:VoiceConnectionStage)=>void,runtime:VoiceRuntime):VoiceConnector;
}

