const field=(value,name)=>{if(typeof value!=='string'||!value.trim())throw Error('Invalid '+name);return value;};

export function memoryOwner(core,runtime){return async input=>{const {method,path:requested,body={}}=input??{};if(!['GET','POST'].includes(method)||typeof requested!=='string')throw Error('Invalid memory request');const url=new URL(requested,'https://extension.invalid'),path=url.pathname;let match;const send=value=>value;
if(path==='/v2/memory/settings'){
 const store=runtime.settings(),before=store.settings();
 if(method==='POST'){
  if(body.embeddingConnectionId!==null&&typeof body.embeddingConnectionId!=='string')throw Error('请选择有效向量连接');
  if(body.embeddingConnectionId)core.embeddings().systemSelection(body.embeddingConnectionId);
  store.configure({...before,embeddingConnectionId:body.embeddingConnectionId,revision:body.expectedRevision});
 }
 return {revision:store.settings().revision,embeddingConnectionId:store.settings().embeddingConnectionId,embeddingConnections:core.embeddings().systemConnections(),index:runtime.retrieval().status()};
}


    if (method === 'GET' && path === '/v2/memory/tree') {
        const organizations = core.catalog().listOrganizations();
        const members = (id)=>core.work().listMembers(id, true);
        return send({
            folders: [
                {
                    label: '用户记忆',
                    scope: 'user'
                },
                {
                    label: '组织记忆',
                    children: organizations.map((o)=>({
                            label: o.name,
                            scope: 'organization',
                            scopeId: o.id,
                            organizationId: o.id
                        }))
                },
                {
                    label: '员工记忆',
                    children: organizations.map((o)=>({
                            label: o.name,
                            children: members(o.id).map((e)=>({
                                    label: e.displayName,
                                    scope: 'employee',
                                    scopeId: e.employeeId,
                                    organizationId: o.id
                                }))
                        }))
                }
            ]
        });
    }
    match = /^\/v2\/organizations\/([^/]+)\/roles$/.exec(path);


    if (method === 'POST' && path === '/v2/memory') {
        if (![
            'user',
            'organization',
            'employee'
        ].includes(String(body.scope)) || body.status !== 'confirmed') throw new Error('请选择长期记忆归属与正式状态。');
        if (!Array.isArray(body.sources) || body.sources.some((source)=>source?.type !== 'owner_note' || source.removedAt)) throw new Error('手动新增记忆须提供用户说明。');
        const entry = core.memory().save(body);
        return send({
            entry
        }, 201);
    }
    if (method === 'GET' && path === '/v2/memory') {
        const scope = url.searchParams.get('scope') ?? 'all';
        if (![
            'all',
            'user',
            'organization',
            'employee'
        ].includes(scope)) throw new Error('Invalid memory scope');
        const organizationId = url.searchParams.get('organizationId') ?? undefined;
        const page = core.memory().list({
            scope: scope === 'all' ? undefined : scope,
            scopeId: scope === 'user' ? null : url.searchParams.get('scopeId') ?? undefined,
            organizationId,
            employeeId: url.searchParams.has('employeeId') ? url.searchParams.get('employeeId') || null : undefined,
            query: url.searchParams.get('term') ?? '',
            status: url.searchParams.get('status') ?? 'confirmed',
            cursor: Number(url.searchParams.get('cursor') ?? 0)
        });
        return send({
            ...page,
            entries: page.entries.map((entry)=>({
                    ...entry,
                    sourcesAvailable: runtime?.sourcesAvailable(entry) ?? false
                }))
        });
    }
    match = /^\/v2\/memory\/([^/]+)$/.exec(path);
    if (method === 'GET' && match) return send({
        entry: core.memory().read(match[1]),
        revisions: core.memory().revisions(match[1])
    });
    if (method === 'POST' && match) {
        const old = core.memory().read(match[1]);
        if (body.status === 'deleted') {
            core.memory().remove(old.id, Number(body.expectedRevision));
            return send({
                deleted: true
            });
        }
        if (body.status !== undefined && ![
            'confirmed',
            'disabled'
        ].includes(String(body.status))) throw new Error('请选择有效的长期记忆状态。');
        const correction = typeof body.correction === 'string' ? body.correction.trim() : '';
        if ((body.content !== undefined && body.content !== old.content || body.conditions !== undefined && body.conditions !== old.conditions) && !correction) throw new Error('请填写纠正依据。');
        const entry = core.memory().save({
            ...old,
            content: body.content === undefined ? old.content : field(body.content, 'content'),
            conditions: body.conditions === undefined ? old.conditions : String(body.conditions),
            sources: correction ? [
                {
                    type: 'owner_note',
                    id: 'owner-revision',
                    quote: correction
                }
            ] : old.sources,
            status: body.status ?? old.status
        }, {
            id: old.id,
            expectedRevision: Number(body.expectedRevision)
        });
        return send({
            entry
        });
    }

throw Error('记忆操作不存在');};}
