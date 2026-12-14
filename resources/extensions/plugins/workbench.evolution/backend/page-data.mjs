// Owner pages get picker data, not native engine diagnostics, commands or environment paths.
// Native optional properties may exist with value undefined; JSON RPC must not receive them.
function pick(row, keys) {
  return Object.fromEntries(keys.filter(key => row[key] !== undefined).map(key => [key,row[key]]));
}
export function ownerPageData(core) {
  return {
    organizations: core.catalog().listOrganizations().map(row => pick(row,['id','name'])),
    engines: core.engines().list().map(engine => ({
      ...pick(engine,['id','displayName','status','selectable','unavailableReason','modelsStatus','fromCache']),
      models: (engine.models ?? []).map(model => ({
        ...pick(model,['id','displayName','isDefault','defaultReasoningEffort','effortSource']),
        supportedReasoningEfforts: (model.supportedReasoningEfforts ?? []).map(effort =>
          pick(effort,['reasoningEffort','description']))
      }))
    }))
  };
}
