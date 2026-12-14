import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/** Transform native command arguments; execution and sandboxing stay in AGY. */
export function commandEnvironment(binding, input, platform = process.platform) {
  if (binding.active !== true || binding.sessionId !== input.conversationId)
    return { decision: 'deny', reason: 'No active Workbench turn for this session.' };
  if (binding.evidenceOnly)
    return binding.workbenchTools?.some(tool => [tool, 'mcp__workbench__' + tool].includes(input.toolCall?.name))
      ? { decision: 'allow' } : { decision: 'deny', reason: 'Evidence sessions use only approved Workbench reads.' };
  const command = input.toolCall?.args?.CommandLine;
  if (input.toolCall?.name !== 'run_command' || typeof command !== 'string')
    throw new Error('Invalid native command hook input');
  if (binding.accessMode !== 'restricted' && binding.accessMode !== 'full-access')
    throw new Error('Invalid Workbench execution mode');
  if (typeof binding.directory !== 'string' || !isAbsolute(binding.directory))
    throw new Error('Invalid Workbench session directory');
  const entries = Object.entries(binding.environment);
  if (
    entries.some(
      ([key, value]) => !/^[A-Z_][A-Z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\0')
    )
  )
    throw new Error('Invalid Workbench command environment');
  const prefix = entries
    .map(([key, value]) =>
      platform === 'win32'
        ? `$env:${key}='${value.replaceAll("'", "''")}'`
        : `export ${key}='${value.replaceAll("'", "'\\''")}'`
    )
    .join('; ');
  return {
    decision: 'allow',
    overwrite: {
      ...(prefix ? { CommandLine: `${prefix}; ${command}` } : {}),
      // Default commands to the bound employee directory on the shared service.
      ...(!input.toolCall.args.Cwd ? { Cwd: binding.directory } : {}),
      BypassSandbox: binding.accessMode === 'full-access',
    },
  };
}

if (process.argv[2]) {
  try {
    let text = '';
    for await (const chunk of process.stdin) {
      text += chunk;
      if (text.length > 1_000_000) throw new Error('Native command hook input exceeded limit');
    }
    const result = commandEnvironment(JSON.parse(readFileSync(process.argv[2], 'utf8')), JSON.parse(text));
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stdout.write(
      JSON.stringify({ decision: 'deny', reason: 'Workbench command environment is unavailable.' })
    );
  }
}
