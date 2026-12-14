import type {ConversationData} from './conversation.ts';
export type HomeTask = {
  id: string;
  title: string;
  status: 'waiting_user' | 'blocked';
  reason: string | null;
  organizationId: string;
  organizationName: string;
  projectId: string | null;
  projectName: string | null;
  conversationId: string;
  conversationTitle: string;
  employeeName: string;
  updatedAt: string;
};
export type RecentConversation = {
  id: string;
  organizationId: string;
  organizationName: string;
  projectId: string | null;
  title: string;
  updatedAt: string;
  status: string | null;
};
export type HomeProjectActivity = {
  projectId: string;
  title: string | null;
  status: string | null;
  hasActiveTasks: boolean;
  updatedAt: string;
};
export type HomeOverview = {
  attention: HomeTask[];
  projectActivities: HomeProjectActivity[];
  directConversations: RecentConversation[];
};

export type ActivityRoot = {id:string;conversationId:string;title:string;conversationTitle:string;status:string};
export type WorkbenchActivity = {
  cursor:number;more:boolean;activeRootIds:string[];rounds:ActivityRoot[];selected:ActivityRoot|null;
  progress:Omit<ConversationData,'messages'>|null;
  changes:{root:ActivityRoot;completedEventId:string|null;activeRunCount:number;
    tasks:{id:string;title:string;status:string;errorText:string|null;updatedAt:string;changed:boolean}[]}[];
};
