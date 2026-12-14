const field=(value,name)=>{if(typeof value!=='string'||!value.trim())throw Error('Invalid '+name);return value;};

export function evolutionOwner(core,service){return async input=>{const {method,path:requested,body={}}=input??{};if(!['GET','POST'].includes(method)||typeof requested!=='string')throw Error('Invalid evolution request');const url=new URL(requested,'https://extension.invalid'),path=url.pathname,send=value=>value;
if(method==='GET'&&path==='/v2/settings/core')return {defaultCore:core.catalog().globalDefaultCore()};
if(method==='POST'&&path==='/v2/evolution/branches')return core.branches().ask(body);
const rollback=/^\/v2\/evolution\/issues\/([^/]+)\/rollback$/.exec(path);if(method==='POST'&&rollback)return service.rollback(rollback[1]);

    if (method === 'GET' && path === '/v2/evolution/settings') return send(service.detail());
    if (method === 'POST' && path === '/v2/evolution/settings') return send({
        settings: service.configure(body)
    });
    if (method === 'GET' && path === '/v2/evolution/overview') return send(service.status());
    const evolutionCursor = Number(url.searchParams.get('cursor') ?? 0);
    if (method === 'GET' && path === '/v2/evolution/runs') return send(service.runs(url.searchParams.get('kind') ?? '', evolutionCursor));
    if (method === 'GET' && path === '/v2/evolution/issues') return send(service.issues(url.searchParams.get('status') ?? '', evolutionCursor));
    if (method === 'GET' && path === '/v2/evolution/branches') return send({
        branches: core.branches().list()
    });
    const issueUpdate = /^\/v2\/evolution\/issues\/([^/]+)$/.exec(path);
    if (method === 'POST' && issueUpdate) return send(service.updateIssue(issueUpdate[1], body));
    const runRetry = /^\/v2\/evolution\/runs\/([^/]+)\/retry$/.exec(path);
    if (method === 'POST' && runRetry) {
        service.retry(runRetry[1]);
        return send({
            retried: true
        });
    }
    const sourceRuns = /^\/v2\/evolution\/tasks\/([^/]+)\/runs$/.exec(path);
    if (method === 'GET' && sourceRuns) {
        const task = core.work().getTask(sourceRuns[1]);
        return send({
            title: task.title,
            conversationId: task.conversationId,
            organizationId: core.work().getConversation(task.conversationId).organizationId,
            runs: core.work().database().prepare(`SELECT id,attempt,core_id AS coreId,status,started_at AS startedAt
        FROM task_runs WHERE task_id=? AND status NOT IN('dispatching','running') ORDER BY attempt DESC`).all(task.id)
        });
    }
    if (method === 'GET' && path === '/v2/evolution/embeddings') return send(core.embeddings().calls({
        cursor: evolutionCursor,
        status: url.searchParams.get('status') ?? ''
    }));
    const embeddingDetail = /^\/v2\/evolution\/embeddings\/([^/]+)$/.exec(path);
    if (method === 'GET' && embeddingDetail) return send(core.embeddings().call(embeddingDetail[1]));

throw Error('自进化操作不存在');};}
