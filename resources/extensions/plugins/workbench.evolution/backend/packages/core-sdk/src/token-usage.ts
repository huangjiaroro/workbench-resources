import type { ContextWindowUsage, TokenUsage } from '../../workbench-protocol/src/token-usage.ts';

export function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function contextWindow(used: unknown, capacity: unknown, estimated?: true): ContextWindowUsage | undefined {
  const count = tokenCount(used), limit = tokenCount(capacity);
  if (count !== undefined && limit) return { used: count, capacity: limit, ...(estimated && { estimated }) };
}

export function reportedTokenUsage(value: unknown): TokenUsage | undefined {
  const data = value as Record<string, unknown> | undefined;
  const total = tokenCount(data?.totalTokens);
  if (total === undefined) return;
  return {
    total,
    input: tokenCount(data?.inputTokens),
    output: tokenCount(data?.outputTokens),
    cacheRead: tokenCount(data?.cachedInputTokens ?? data?.cachedReadTokens),
    cacheWrite: tokenCount(data?.cacheWriteInputTokens ?? data?.cachedWriteTokens),
  };
}
