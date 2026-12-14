/** Permission DTOs shared by policy storage and the owner editor; contains no database/runtime code. */
export const resourceKinds = [
  'organizations',
  'skills',
  'plugins',
  'artifacts',
  'history',
  'memory',
] as const;
export const maintenancePermissions = [
  'config.read',
  'config.write',
  'config.admin',
  'resource.install',
  'diagnosis.read',
  'memory.write',
] as const;
export type ResourceKind = (typeof resourceKinds)[number];
export type AccessScope = 'none' | 'own' | 'selected' | 'all';
export type ResourceRule = { read: AccessScope; write: AccessScope; organizationIds: string[] };
export type AccessPolicy = {
  resources: Record<ResourceKind, ResourceRule>;
  roles: Record<string, { resources?: Partial<Record<ResourceKind, ResourceRule>> }>;
};
