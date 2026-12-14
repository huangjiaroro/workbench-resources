/** Historical identities for retained template decoding and explicit Hub origin adoption. */
const historicalBundledResources = {
  plugin: ['message-notifications', 'ollama-embeddings'],
  skill: [
    'organization-maintenance',
    'runtime-diagnosis',
    'workbench-hub',
    'workbench-skill-creator',
    'workbench-plugin-creator',
    'workbench-resource-authoring',
    'memory-management',
    'memory-maintenance',
    'self-evolution-maintenance',
    'okf',
    'knowledge-search',
    'project-coordination',
  ],
} as const;
export function wasBundledResource(kind: 'plugin' | 'skill', id: string): boolean {
  return (historicalBundledResources[kind] as readonly string[]).includes(id);
}
