// Retired CLI: fail before reading sources, credentials or contacting any Hub.
console.error('sync:pack 已退役：不再发布或采用旧组织模板。新团队请使用 team-provider-v2 工作区 provider，通过 pnpm sync:plugin 发布。离线源码归档仍可使用 pnpm bundle:pack。');
process.exitCode = 1;
