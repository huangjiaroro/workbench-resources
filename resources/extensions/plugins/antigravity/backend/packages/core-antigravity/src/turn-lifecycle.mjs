import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';

/** Native Stop observations carry no authority and never request another model turn. */
function recordTurnStop(bindingPath, input) {
  const binding = JSON.parse(readFileSync(bindingPath, 'utf8'));
  if (binding.active !== true || binding.sessionId !== input.conversationId)
    throw new Error('No active Workbench execution for this Stop hook');
  if (typeof input.fullyIdle !== 'boolean' || typeof binding.turnId !== 'string')
    throw new Error('Invalid Antigravity Stop observation');
  const path = bindingPath + '.stop';
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(
    temporary,
    JSON.stringify({
      sessionId: input.conversationId,
      turnId: binding.turnId,
      fullyIdle: input.fullyIdle,
      ...(typeof input.lastUserInput === 'string'
        ? { inputDigest: createHash('sha256').update(input.lastUserInput).digest('hex') }
        : {}),
    }),
    { flag: 'wx', mode: 0o600 }
  );
  renameSync(temporary, path);
}

if (process.argv[2]) {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  recordTurnStop(process.argv[2], JSON.parse(text));
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}
