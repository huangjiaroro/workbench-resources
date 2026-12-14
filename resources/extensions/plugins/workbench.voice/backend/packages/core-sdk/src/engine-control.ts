import type { CoreModel, ExecutionAccessMode } from './types.ts';

export type EngineConnection = {
  sourcePath: string;
  revision: string;
  provider: string;
  models: CoreModel[];
};
export type EngineAuthentication = {
  status: 'authenticated' | 'unauthenticated' | 'unknown';
  method?: string | null;
  detail: string;
};
export type EngineLoginAction =
  | { kind: 'file'; path: string }
  | { kind: 'command'; command: string; args: string[]; env?: Record<string, string> };
export type EngineProbeResult = {
  authentication?: EngineAuthentication;
  models?: CoreModel[];
  modelsDetail?: string;
  connection?: EngineConnection;
  connectionStatus?: 'unconfigured' | 'configured' | 'verified';
  error?: string;
};
export type EngineProbeContext = {
  command: string;
  runtimeRoot: string;
  connectionSource?: string;
  previous: { authentication: string; connectionRevision?: string; connectionStatus?: string };
  signal: AbortSignal;
  invoke(command: string, args: string[]): Promise<{ code: number | null; text: string }>;
};
/** Vendor policy. The host retains settings, process ownership, observation races and admission. */
export interface EngineControl {
  command(context?: {runtimeRoot:string}): string;
  prepare?(context: {runtimeRoot:string;command?:string;signal:AbortSignal}): Promise<void>;
  metadataEnvironment?: Record<string, string>;
  authenticationSource: 'shared' | 'isolated';
  connection?: { defaultSource(): string; read(source: string): EngineConnection; modelsDetail: string };
  selectionIssue?(input: {
    accessMode: ExecutionAccessMode;
    clientRevision: string;
  }): { code: string; message: string } | undefined;
  probe(context: EngineProbeContext): Promise<EngineProbeResult>;
  login(context: { command: string; runtimeRoot: string; connectionSource?: string }): EngineLoginAction;
}

export const needsEngineLogin = (text: string) =>
  /not logged in|not authenticated|\bUNAUTHENTICATED\b|please (?:log ?in|sign ?in)|login required|authentication required|未登录或认证失效|authentication_error|invalid_grant|(?:access|refresh) token (?:has )?expired/i.test(
    text
  );
