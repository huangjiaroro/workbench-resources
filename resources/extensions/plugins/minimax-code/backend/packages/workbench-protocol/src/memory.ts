/** Shared memory DTOs; no persistence or runtime dependencies. */
export type MemoryScope='user'|'organization'|'employee';
export type MemoryStatus='confirmed'|'disabled';
export type MemorySource={type:'owner_note'|'message'|'task'|'file'|'invocation'|'memory'|'event';
  id:string;version?:number;revision?:number;quote?:string;hash?:string;removedAt?:string;organizationId?:string|null;projectId?:string|null;employeeId?:string|null};
export type MemoryEntry={id:string;scope:MemoryScope;scopeId:string|null;organizationId:string|null;employeeId:string|null;
  content:string;conditions:string;tags:string[];sources:MemorySource[];status:MemoryStatus;revision:number;
  sourceTaskId:string|null;createdAt:string;updatedAt:string};
export type MemoryInput={scope:MemoryScope;scopeId:string|null;organizationId:string|null;employeeId?:string|null;
  content:string;conditions:string;tags:string[];sources:MemorySource[];status:MemoryStatus};
