import type { WorkbenchActivity } from './home.ts';
/** Workbench package declaration. Host source is executable only after exact local approval. */
export const platformSlots = [
  'navigation.employees', 'navigation.teams', 'navigation.engines', 'navigation.apps',
  'organization.tab',
  'conversation.view', 'conversation.tab',
  'conversation.input',
  'settings.panel',
  'gallery.card',
] as const;
export type PlatformSlot = string;
export type PlatformSlotDefinition = {
  id: string;
  context: 'workbench' | 'organization' | 'conversation';
};
export type PlatformContext = {
  actor?:Readonly<{kind:'owner';id:'local-owner'}|{kind:'device';id:string}>;
  organizationId: string;
  conversationId?: string;
  taskId?: string;
  /** Captured by Core for this tool invocation, never accepted from page arguments. */
  userMessageId?:string;
  employeeId?: string;
  workspaceId?: string;
  role: 'owner' | 'employee' | 'remote' | 'background';
  allowHistory?: boolean;
};
export type PlatformOwnerContext = { role: 'owner' };
export type PlatformField = {
  id: string;
  label: string;
  kind: 'text' | 'multiline' | 'number' | 'boolean';
  required?: boolean;
};
export type PlatformAction = {
  id: string;
  label: string;
  service: string;
  method: string;
  fields?: PlatformField[];
};
export type PlatformStorageScope = 'organization' | 'workbench' | 'employee' | 'workspace' | 'session';
export type PlatformFrontend = {
  entry: string;
  styles: readonly string[];
  scripts: readonly string[];
  files: readonly { path: string; content: string }[];
};
export type PlatformDesktop = {
  iconPath?: string;
  eventSubscriptions?: readonly import('./platform-events.ts').EventInterest[];
  version?:string;
  title: string;
  entry: string;
  width: number;
  height: number;
  transparent?: boolean;
  alwaysOnTop?: boolean;
  methods: string[];
  events?: string[];
};
export type DesktopHostContext = Readonly<{
  provide(methods: Record<string, (input: unknown) => unknown>): void;
  activity(query: unknown): WorkbenchActivity;
}>;
export type PlatformView = {
  /** Host projection only: declared active providers with a visible frontend in this room. */
  viewDependencies?: readonly string[];
  iconPath?: string;
  eventSubscriptions?: readonly import('./platform-events.ts').EventInterest[];
  events?: readonly string[];
  frontend?: PlatformFrontend;
  id: string;
  title: string;
  description?: string;
  slot: PlatformSlot;
  outlet?: string;
  owner?: true;
  initialAction?: string;
  actions: PlatformAction[];
};
export const platformVersion = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
export function platformSatisfies(version: string, range: string) {
  const base = range.replace(/^\^/, '');
  if (!platformVersion.test(version) || !platformVersion.test(base)) return false;
  if (!range.startsWith('^')) return version === base;
  const [a, b, c] = base.split('.').map(Number),
    [x, y, z] = version.split('.').map(Number);
  return x === a && (a === 0 ? y === b && (b === 0 ? z === c : z >= c) : y > b || (y === b && z >= c));
}
const forbidden = new Set(['constructor', 'prototype', '__proto__']);
export function safePlatformJson(value: unknown, maxBytes = 65536): unknown {
  let nodes = 0,
    bytes = 0;
  function check(v: unknown, depth: number): void {
    if (++nodes > 10000 || depth > 30 || bytes > maxBytes) throw new Error('JSON size/depth limit');
    if (typeof v === 'string') {
      bytes += v.length;
      return;
    }
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return;
    if (Array.isArray(v)) {
      if (v.length > 4096) throw Error('JSON array limit');
      for (const el of v) check(el, depth + 1);
      return;
    }
    if (typeof v !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(v)))
      throw Error('Invalid JSON value');
    for (const [k, x] of Object.entries(v)) {
      if (forbidden.has(k)) throw Error('Forbidden JSON key');
      bytes += k.length;
      check(x, depth + 1);
    }
  }
  check(value, 0);
  const s = JSON.stringify(value);
  if (new TextEncoder().encode(s).length > maxBytes) throw Error('JSON size limit');
  return JSON.parse(s);
}
