import {isEngineId} from './engine-id.ts';
import type {CoreChoice} from '../../core-sdk/src/core-registry.ts';
export type {CoreChoice} from '../../core-sdk/src/core-registry.ts';
export type SendMessageInput = {
    requestKey: string;
    employeeId: string;
    text: string;
    taskId?:string;
    contextTaskId?: string | null;
    attachmentIds?: string[];
    execution?: {
        coreId: CoreChoice;
        selectionCoreId?: Exclude<CoreChoice, 'auto'>;
        model?: string | null;
        reasoningEffort?: string | null;
    };
};
export type SendMessageResult = {
    commandId: string;
    requestKey: string;
    state: 'accepted';
    messageId: string;
    taskId: string;
};
export class WorkbenchError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; }
}
/** An expected business condition with an explicit recovery action, not a failed tool execution. */
export class ToolActionRequired extends WorkbenchError {
    readonly nextAction: string;
    readonly details: Record<string, unknown>;
    constructor(code: string, message: string, nextAction: string, details: Record<string, unknown> = {}) {
        super(code, message, 409); this.nextAction = nextAction; this.details = details;
    }
    receipt() { return {status: 'blocked' as const, code: this.code, reason: this.message, nextAction: this.nextAction, details: this.details}; }
}
export function canonicalJson(value: unknown): string {
    function normalize(item: unknown): unknown {
        if (Array.isArray(item))
            return item.map(normalize);
        if (item !== null && typeof item === 'object')
            return Object.fromEntries(Object.entries(item)
                .filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
                .map(([key, entry]) => [key, normalize(entry)]));
        return item;
    }
    return JSON.stringify(normalize(value)) ?? 'null';
}
function text(value: unknown, name: string, max: number): string {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
        throw new WorkbenchError('invalid_input', `Invalid ${name}`);
    return value;
}
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new WorkbenchError('invalid_input', 'Expected JSON object');
    return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[]): void {
    if (Object.keys(value).some(key => !allowed.includes(key)))
        throw new WorkbenchError('invalid_input', 'Unknown send field');
}
export function parseSendMessage(value: unknown): SendMessageInput {
    const input = object(value);
    keys(input, ['requestKey', 'employeeId', 'text','taskId', 'contextTaskId', 'execution', 'attachmentIds']);
    const result: SendMessageInput = { requestKey: text(input.requestKey, 'request key', 128), employeeId: text(input.employeeId, 'employee', 200), text: text(input.text, 'message', 20000) };
    if(input.taskId!==undefined)result.taskId=text(input.taskId,'task',200);
    if (input.contextTaskId !== undefined)
        result.contextTaskId = input.contextTaskId === null ? null : text(input.contextTaskId, 'context task', 200);
    if(input.attachmentIds!==undefined){
      if(!Array.isArray(input.attachmentIds)||input.attachmentIds.length>20||new Set(input.attachmentIds).size!==input.attachmentIds.length)throw new WorkbenchError('invalid_input','Invalid attachments');
      result.attachmentIds=input.attachmentIds.map(id=>text(id,'attachment',100));
    }
    if (input.execution !== undefined) {
        const execution = object(input.execution);
        keys(execution, ['coreId', 'selectionCoreId', 'model', 'reasoningEffort']);
        if (execution.coreId !== 'auto' && !isEngineId(execution.coreId))
            throw new WorkbenchError('invalid_input', 'Unsupported Core');
        result.execution = { coreId: execution.coreId as CoreChoice };
        if (execution.selectionCoreId !== undefined) {
            if (!isEngineId(execution.selectionCoreId))
                throw new WorkbenchError('invalid_input', 'Invalid selected Core');
            result.execution.selectionCoreId = execution.selectionCoreId;
        }
        for (const key of ['model', 'reasoningEffort'] as const)
            if (execution[key] !== undefined)
                result.execution[key] = execution[key] === null ? null : text(execution[key], key, 200);
    }
    return result;
}

export {organizationWorkModes,parseOrganizationWorkMode,type OrganizationWorkMode,type OrganizationConversation} from './organization.ts';

export * from './tool-schema.ts';
