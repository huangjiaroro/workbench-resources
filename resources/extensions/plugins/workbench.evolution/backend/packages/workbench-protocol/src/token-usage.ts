export type TokenUsage = Readonly<{
  total: number;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  mainAgentOnly?: boolean;
}>;

export type ContextWindowUsage = Readonly<{
  used: number;
  capacity: number;
  estimated?: boolean;
}>;

export type ContextWindowSnapshot = Readonly<{
  startedAt: string;
  model: string | null;
  context: ContextWindowUsage;
}>;

export type RunUsage = Readonly<{
  tokens?: TokenUsage;
  context?: ContextWindowUsage;
}>;
