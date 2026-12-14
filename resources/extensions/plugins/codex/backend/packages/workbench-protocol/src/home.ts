import type {ConversationData} from './conversation.ts';
export type RecentConversation = {id:string;workspaceId:string;kind:'employee'|'team';title:string;updatedAt:string;status:string|null};
export type HomeTask = {id:string;title:string;conversationId:string;workspaceId:string;employeeName:string;reason:string|null;status:'waiting_user'|'blocked';updatedAt:string};
export type HomeOverview = {attention:HomeTask[];directConversations:RecentConversation[]};
export type ActivityRoot = {id:string;conversationId:string;title:string;conversationTitle:string;status:string};
export type WorkbenchActivity = {
  cursor:number;more:boolean;activeRootIds:string[];rounds:ActivityRoot[];selected:ActivityRoot|null;
  progress:Omit<ConversationData,'messages'>|null;
  changes:{root:ActivityRoot;completedEventId:string|null;activeRunCount:number;
    tasks:{id:string;title:string;status:string;errorText:string|null;updatedAt:string;changed:boolean}[]}[];
};
