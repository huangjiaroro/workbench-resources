type Workbench={context:{conversationId:string};data:any;call:(action:string,input?:unknown)=>Promise<any>;rtc:(op:string,input?:unknown)=>Promise<any>;composer:(op:string,input?:unknown)=>Promise<any>;on:(topic:string,callback:(input:any)=>void)=>(()=>void);onData:(callback:(input:any)=>void)=>(()=>void)};
export const workbench=(window as unknown as {workbench:Workbench}).workbench;
