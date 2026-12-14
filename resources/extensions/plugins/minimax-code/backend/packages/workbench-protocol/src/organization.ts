export type OrganizationWorkMode = 'projects' | 'conversations' | 'both';
export type HarnessMode = 'native' | 'general';

export function parseHarnessMode(value: unknown): HarnessMode {
  if (value !== 'native' && value !== 'general') throw new Error('无效的 Agent 运行模式');
  return value;
}

export const organizationWorkModes: Record<OrganizationWorkMode, string> = {
  projects: '仅作品', conversations: '仅对话', both: '作品与对话',
};
export function parseOrganizationWorkMode(value: unknown): OrganizationWorkMode {
  if (value !== 'projects' && value !== 'conversations' && value !== 'both') throw new Error('Invalid organization work mode');
  return value;
}
export type OrganizationConversation = {
  id: string; organizationId: string; projectId: string | null; title: string;
  createdAt: string; archived: number;
  developmentKind?: 'employee' | 'organization' | 'skill' | 'plugin' | null;
};
