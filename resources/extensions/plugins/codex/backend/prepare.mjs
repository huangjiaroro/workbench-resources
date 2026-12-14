import provider from './provider.mjs';
let input='';for await(const chunk of process.stdin)input+=chunk;
const request=JSON.parse(input);
await provider.control.prepare?.({runtimeRoot:request.targetRoot,signal:new AbortController().signal});
