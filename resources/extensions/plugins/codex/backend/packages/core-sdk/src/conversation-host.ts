import type {SendMessageInput,SendMessageResult} from '../../workbench-protocol/src/index.ts';

export type ConversationCaller=Readonly<{kind:'owner';id:'local-owner'}|{kind:'device';id:string}|{kind:'extension';id:string}>;
/** Native Core port. Authorization and durable task acceptance always stay in Workbench. */
export type ConversationControlLease=Readonly<{check():void;signal?:AbortSignal;release():void}>;
export interface ConversationHost {
  /** A live check for one already authorized connection; grants no command or data access. */
  bindControl(caller:ConversationCaller,conversationId:string):ConversationControlLease;
  authorize(caller:ConversationCaller,conversationId:string,access:'read'|'control'):void;
  members(caller:ConversationCaller,conversationId:string):readonly {employeeId:string}[];
  send(caller:ConversationCaller,conversationId:string,input:SendMessageInput):SendMessageResult;
  completedReplies(caller:ConversationCaller,conversationId:string,employeeId:string,taskIds:string[]):readonly {id:string;body:string}[];
}
