import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {isEngineId} from './packages/workbench-protocol/src/engine-id.ts';
export function createEvolution(core,memoryApi,runtimeRoot,organizations){
 const evidenceTools=[...core.toolDefinitions(),...memoryApi.contracts()];
 const granted=organizationId=>organizations().includes(organizationId);
 const assertGranted=organizationId=>{if(organizationId&&!granted(organizationId))throw Error("当前组织未授权自进化扩展");};
 const {memoryHash,isLeaderReviewTask,explicitLongTermPreference}=memoryApi.helpers();
 const transaction=(_db,action)=>core.transaction(action),publicToolDetail=value=>core.publicToolDetail(value);
 function settled(status) {
    return [
        'completed',
        'failed',
        'cancelled'
    ].includes(status);
}
class EvolutionEvidence {
    work;
    constructor(work){
        this.work = work;
    }
    get db() {
        return this.work.database();
    }
    snapshot(rootTaskId) {
        const root = this.work.getTask(rootTaskId);
        if (root.parentTaskId || !settled(root.status)) return null;
        const tree = this.work.collaboration.tasks(rootTaskId);
        if (tree.some((task)=>!settled(task.status)) || this.work.collaboration.activeRuns(rootTaskId).length) return null;
        const ids = JSON.stringify(tree.map((task)=>task.id));
        if (this.db.prepare(`SELECT 1 FROM capability_invocations WHERE task_id IN (SELECT value FROM json_each(?))
      AND status IN('prepared','submitting','submitted','running','collecting','submission_unknown','outcome_unknown') LIMIT 1`).get(ids)) return null;
        const userRows = this.db.prepare(`SELECT id,body FROM conversation_messages
      WHERE author_kind='user' AND task_id IN (SELECT value FROM json_each(?))
      ORDER BY created_at DESC,rowid DESC LIMIT 5`).all(ids);
        const users = userRows.reverse().map((message)=>({
                ...message,
                hash: memoryHash(message.body)
            }));
        const triggers = this.db.prepare(`SELECT m.body FROM work_commands r JOIN conversation_messages m ON m.id=json_extract(r.result_json,'$.messageId')
      WHERE r.actor_kind='extension' AND json_extract(r.result_json,'$.taskId') IN (SELECT value FROM json_each(?)) AND m.author_kind='system'
      ORDER BY m.created_at DESC LIMIT 5`).all(ids);
        const maintenanceResults = this.db.prepare(`SELECT i.title,i.conclusion FROM improvement_issues i
      JOIN evolution_runs r ON r.id=i.batch_id WHERE r.kind='maintenance' AND r.task_id=?
      AND r.status='completed' AND i.status IN('observing','resolved') LIMIT 5`).all(rootTaskId);
        if (!users.length && !triggers.length && !maintenanceResults.length) return null;
        const tasks = tree.map((item)=>{
            const task = this.work.getTask(item.id);
            const evidence = {
                id: task.id,
                status: task.status,
                result: task.resultText,
                error: task.errorText
            };
            return {
                ...evidence,
                error: evidence.error ?? null,
                employeeId: item.employeeId,
                title: task.title,
                sourceHash: memoryHash(evidence)
            };
        });
        return {
            rootTaskId,
            tasks,
            users,
            triggers,
            maintenanceResults
        };
    }
    resolve(source) {
        if (source.type === 'message') {
            const message = this.db.prepare(`SELECT m.body,m.author_kind,c.organization_id,c.project_id
        FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=?`).get(source.id);
            if (!message) throw new Error('来源消息已删除。');
            const body = String(message.body), hash = memoryHash(body);
            if (source.hash && source.hash !== hash) throw new Error('来源消息已变化。');
            const userMessage = message.author_kind === 'user';
            return {
                source: {
                    ...source,
                    hash,
                    organizationId: String(message.organization_id),
                    projectId: message.project_id
                },
                body,
                flags: {
                    userMessage,
                    review: false
                }
            };
        }
        if (source.type === 'event') {
            const event = this.db.prepare(`SELECT kind,payload_json AS payloadJson FROM work_events
        WHERE id=? AND visibility='public' AND kind='tool.completed'`).get(source.id);
            const owner = this.db.prepare('SELECT task_id FROM work_events WHERE id=?').get(source.id);
            if (!event || !owner?.task_id) throw new Error('来源工具事件已删除。');
            const task = this.work.getTask(String(owner.task_id));
            const conversation = this.work.getConversation(task.conversationId);
            const hash = memoryHash(event);
            if (source.hash && source.hash !== hash) throw new Error('来源工具证据已变化。');
            return {
                source: {
                    ...source,
                    hash,
                    organizationId: String(conversation.organizationId),
                    projectId: conversation.projectId
                },
                taskId: task.id,
                body: String(event.payloadJson),
                flags: {
                    userMessage: false,
                    review: false
                }
            };
        }
        if (source.type !== 'task') throw new Error('洞察证据须引用批内任务或消息。');
        const task = this.work.getTask(source.id);
        if (!settled(task.status)) throw new Error('来源任务尚未结束。');
        const conversation = this.work.getConversation(task.conversationId);
        const hash = memoryHash({
            id: task.id,
            status: task.status,
            result: task.resultText,
            error: task.errorText
        });
        if (source.hash && source.hash !== hash) throw new Error('来源执行结果已变化。');
        return {
            source: {
                ...source,
                hash,
                organizationId: String(conversation.organizationId),
                projectId: conversation.projectId,
                employeeId: this.work.sessionEmployeeId(task.employeeSessionId)
            },
            taskId: task.id,
            body: task.resultText ?? '',
            flags: {
                userMessage: false,
                review: isLeaderReviewTask(this.work, source)
            }
        };
    }
}

function offset(value) {
    const n = Number(value ?? 0);
    if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) throw new Error('无效的读取游标。');
    return n;
}
class EvolutionQueries {
    sources = new Map();
    readRevisions = new Map();
    employees = new Set();
    work;
    memory;
    evidence;
    organizationId;
    integration;
    #skills = new Map();
    #calls = 0;
    #remaining = 36_000;
    limited = false;
    constructor(work, memory, evidence, organizationId, integration = false){
        this.work = work;
        this.memory = memory;
        this.evidence = evidence;
        this.organizationId = organizationId;
        this.integration = integration;
    }
    get db() {
        return this.memory.db;
    }
    checkBudget() {
        assertGranted(this.organizationId);
        if (++this.#calls > 15 || this.#remaining <= 0) {
            this.limited = true;
            throw new Error('本批补读预算已用完。');
        }
    }
    measure(result) {
        const length = JSON.stringify(result).length;
        if (length > this.#remaining) throw new Error('该读取结果超出本批剩余预算。');
        this.#remaining -= length;
        return result;
    }
    add(source) {
        this.sources.set(source.id, source);
    }
    source(id) {
        const source = this.sources.get(id);
        if (!source) throw new Error('来源未由本批授权查询实际返回。');
        return this.evidence.resolve(source);
    }
    task(taskId) {
        if (this.sources.get(taskId)?.type !== 'task') throw new Error('此任务不在本批读取范围。');
        const task = this.work.getTask(taskId);
        if (this.work.getConversation(task.conversationId).organizationId !== this.organizationId) throw new Error('不允许跨组织读取该任务。');
        return task;
    }
    query(name, args) {
        this.checkBudget();
        const id = String(args.id ?? '');
        const cursor = offset(args.cursor);
        if (name === 'search_memory') {
            const scope = String(args.scope ?? 'organization');
            if (![
                'user',
                'organization',
                'employee'
            ].includes(scope) || args.organizationId && args.organizationId !== this.organizationId || scope === 'employee' && !this.employees.has(String(args.scopeId))) throw new Error('此记忆归属不在本批读取范围。');
            const result = this.memory.list({
                scope: scope,
                organizationId: scope === 'user' ? undefined : this.organizationId,
                scopeId: scope === 'employee' ? String(args.scopeId) : undefined,
                status: this.integration ? 'all' : 'confirmed',
                query: String(args.query ?? ''),
                cursor,
                limit: 10
            });
            return this.measure({
                nextCursor: result.nextCursor,
                entries: result.entries.map((entry)=>({
                        id: entry.id,
                        revision: entry.revision,
                        scope: entry.scope,
                        scopeId: entry.scopeId,
                        status: entry.status,
                        content: entry.content.slice(0, 360),
                        conditions: entry.conditions.slice(0, 180)
                    }))
            });
        }
        if (name === 'read_memory' || name === 'read_memory_history') {
            const entry = this.memory.read(String(args.memoryId ?? id));
            if (entry.scope !== 'user' && entry.organizationId !== this.organizationId || entry.scope === 'employee' && !this.employees.has(String(entry.scopeId)) || !this.integration && entry.status !== 'confirmed') throw new Error('此记忆不在本批读取范围。');
            if (name === 'read_memory_history') {
                if (!this.integration) throw new Error('只有整合批次可以查看历史修订。');
                const revisions = this.memory.revisions(entry.id);
                return this.measure(publicToolDetail({
                    revisions: revisions.slice(cursor, cursor + 5),
                    nextCursor: revisions.length > cursor + 5 ? cursor + 5 : null
                }));
            }
            const result = this.measure(entry);
            this.readRevisions.set(entry.id, entry.revision);
            for (const source of entry.sources){
                if (!source.removedAt && source.organizationId === this.organizationId && [
                    'message',
                    'task',
                    'event'
                ].includes(source.type)) this.add(source);
            }
            return result;
        }
        if (name === 'read_memory_source') {
            const selector = args.source;
            const id = String(selector?.id ?? '');
            if (this.sources.get(id)?.type !== selector?.type) throw new Error('此证据未登记，或来源类型不匹配。');
            const material = this.source(id);
            if (material.source.organizationId !== this.organizationId) throw new Error('此证据超出本批组织。');
            return this.measure(publicToolDetail(material));
        }
        if (name === 'search_workspace') {
            const query = String(args.query ?? '');
            if (query.length > 200) throw new Error('搜索词超出长度。');
            const matches = this.db.prepare(`SELECT t.id,t.title,t.updated_at,e.employee_id FROM work_tasks t
        JOIN conversations c ON c.id=t.conversation_id JOIN employee_sessions e ON e.id=t.employee_session_id
        WHERE c.organization_id=? AND t.status IN('completed','failed','cancelled')
        AND (?='' OR c.project_id=?) AND (?='' OR e.employee_id=?)
        AND (instr(t.title,?)>0 OR instr(t.prompt,?)>0 OR instr(COALESCE(t.result_text,''),?)>0)
        ORDER BY t.updated_at DESC,t.id LIMIT 11 OFFSET ?`).all(this.organizationId, String(args.projectId ?? ''), String(args.projectId ?? ''), String(args.employeeId ?? ''), String(args.employeeId ?? ''), query, query, query, cursor);
            const page = matches.slice(0, 10);
            const result = this.measure({
                tasks: page,
                nextCursor: matches.length > 10 ? cursor + 10 : null
            });
            for (const task of page){
                this.add(this.evidence.resolve({
                    type: 'task',
                    id: String(task.id)
                }).source);
            }
            return result;
        }
        if (name === 'get_employee_task_result' || name === 'maintenance_read' && args.kind === 'task') {
            const task = this.task(String(args.taskId ?? id));
            if (name === 'maintenance_read') return this.configuration(task.id, cursor);
            const history = this.work.taskExecutionHistory(task, {
                runId: typeof args.runId === 'string' ? args.runId : undefined,
                includeProcess: args.includeProcess === true,
                afterAttempt: offset(args.afterAttempt),
                afterSequence: offset(args.afterSequence),
                afterMessage: offset(args.afterMessage)
            }, true);
            const result = this.measure(publicToolDetail(history));
            this.add(this.evidence.resolve({
                type: 'task',
                id: task.id
            }).source);
            const events = result?.process?.events;
            if (events) for (const event of events){
                if (event.kind === 'tool.completed' && !event.payloadTruncated) this.add(this.evidence.resolve({
                    type: 'event',
                    id: event.id
                }).source);
            }
            return result;
        }
        if (name === 'maintenance_read' && args.kind === 'skill') {
            const key = JSON.stringify([
                id,
                String(args.version ?? '')
            ]);
            const skill = this.#skills.get(key);
            if (!skill || skill.plugin) throw new Error('请先从获准任务快照取得独立 Skill 的准确版本。');
            const resource = this.db.prepare(`SELECT package_json FROM skill_definitions WHERE id=? AND version=? AND digest=?
        UNION ALL SELECT package_json FROM resource_package_archives WHERE kind='skill' AND id=? AND version=? AND digest=? LIMIT 1`).get(id, skill.version, skill.digest, id, skill.version, skill.digest);
            if (!resource) throw new Error('该准确版本的 Skill 正文当前不可用。');
            const files = JSON.parse(String(resource.package_json));
            const text = files.find((file)=>file.path === 'SKILL.md');
            if (!text) throw new Error('该 Skill 没有保存入口正文。');
            const body = Buffer.from(text.content, 'base64').toString('utf8');
            return this.measure({
                id,
                version: skill.version,
                digest: skill.digest,
                content: body.slice(cursor, cursor + 4000),
                nextCursor: cursor + 4000 < body.length ? cursor + 4000 : null
            });
        }
        if (name === 'maintenance_read' && args.kind === 'issues' && id === this.organizationId) {
            const rows = this.db.prepare(`SELECT id,title,observation,status,conclusion FROM improvement_issues
        WHERE organization_id=? ORDER BY updated_at DESC,id LIMIT 11 OFFSET ?`).all(id, cursor);
            return this.measure(publicToolDetail({
                issues: rows.slice(0, 10),
                nextCursor: rows.length > 10 ? cursor + 10 : null
            }));
        }
        throw new Error('此工具或读取对象未获本批授权。');
    }
    configuration(taskId, cursor) {
        const row = this.db.prepare(`SELECT id,core_id,attempt,config_snapshot_json FROM task_runs WHERE task_id=? AND finished_at IS NOT NULL
      ORDER BY attempt DESC LIMIT 1 OFFSET ?`).get(taskId, cursor);
        if (!row?.config_snapshot_json) throw new Error('该执行没有保存配置快照。');
        const config = JSON.parse(String(row.config_snapshot_json));
        const skills = Array.isArray(config.skills) ? config.skills : [];
        const plugins = Array.isArray(config.plugins) ? config.plugins.map(({ id, version, digest, description })=>({
                id,
                version,
                digest,
                description
            })) : [];
        const result = this.measure(publicToolDetail({
            runId: row.id,
            core: row.core_id,
            attempt: row.attempt,
            employeeInstructions: config.employeeInstructions,
            role: config.role,
            employeePlaybook: config.employeePlaybook ?? config.contextDocuments?.['employee-playbook.md'],
            organizationPlaybook: config.playbook ?? config.contextDocuments?.['organization-playbook.md'],
            deliveredMemory: config.contextDocuments?.['memory-summary.json'],
            skills,
            plugins,
            nextCursor: this.db.prepare('SELECT 1 FROM task_runs WHERE task_id=? AND finished_at IS NOT NULL LIMIT 1 OFFSET ?').get(taskId, cursor + 1) ? cursor + 1 : null
        }));
        for (const skill of skills)this.#skills.set(JSON.stringify([
            skill.id,
            skill.version
        ]), skill);
        return result;
    }
}

function list(value) {
    if (!Array.isArray(value) || value.length > 60 || value.some((item)=>!item || typeof item !== 'object' || Array.isArray(item))) throw new Error('后台候选列表无效。');
    return value;
}
function short(value, maximum) {
    if (typeof value !== 'string' || !value.trim() || value.length > maximum) throw new Error('内容不完整或超出字数。');
    return value.trim();
}
function applyIntegration(queries, candidates, output) {
    const db = queries.db;
    return transaction(db, ()=>{
        const ids = new Set(candidates.map((candidate)=>candidate.id));
        const covered = new Set();
        const rejected = new Map();
        for (const decision of list(output.rejected)){
            const id = String(decision.candidateId);
            if (!ids.has(id) || rejected.has(id)) throw new Error('拒绝决定引用了未知或重复候选。');
            rejected.set(id, short(decision.reason, 1000));
            covered.add(id);
        }
        const plan = [];
        const targets = new Set();
        for (const change of list(output.changes)){
            if (![
                'create',
                'revise',
                'disable'
            ].includes(String(change.action)) || !Array.isArray(change.candidateIds) || !change.candidateIds.length || change.candidateIds.some((id)=>!ids.has(id) || rejected.has(id))) throw new Error('整合变更必须引用本批未被拒绝的候选。');
            const candidateIds = [
                ...new Set(change.candidateIds)
            ];
            for (const id of candidateIds)covered.add(id);
            const id = change.action === 'create' ? undefined : String(change.id);
            if (id) {
                if (targets.has(id)) throw new Error('同一正式条目在一个批次中只能修改一次。');
                targets.add(id);
            }
            plan.push({
                id,
                change,
                candidateIds
            });
        }
        if (covered.size !== ids.size) throw new Error('整合遗漏了候选处置，批次可以重试。');
        const used = new Set();
        const changes = [];
        const pending = [];
        for (const { id, change, candidateIds } of plan){
            const old = id ? queries.memory.read(id) : undefined;
            if (old && queries.readRevisions.get(old.id) !== old.revision) throw new Error('需要读取目标的准确修订，或记忆已被更新。');
            const scope = old?.scope ?? change.scope;
            if (![
                'user',
                'organization',
                'employee'
            ].includes(scope)) throw new Error('无效的记忆归属。');
            const organizationId = scope === 'user' ? null : queries.organizationId;
            const scopeId = old ? old.scopeId : scope === 'organization' ? organizationId : scope === 'employee' ? String(change.employeeId ?? '') : null;
            if (scope === 'employee' && !queries.employees.has(String(scopeId))) throw new Error('员工记忆超出本次候选的授权范围。');
            const refs = new Set(candidates.filter((candidate)=>candidateIds.includes(candidate.id)).flatMap((candidate)=>candidate.sources.map((source)=>source.id)));
            if (change.sourceIds !== undefined && (!Array.isArray(change.sourceIds) || change.sourceIds.length > 12)) throw new Error('补充证据列表无效。');
            for (const id of change.sourceIds ?? [])refs.add(id);
            let entry;
            try {
                const evidence = [
                    ...refs
                ].flatMap((id)=>{
                    try {
                        return [
                            queries.source(id)
                        ];
                    } catch (error) {
                        if (!queries.sources.has(id)) throw error;
                        return [];
                    }
                });
                if (evidence.some((item)=>item.source.organizationId !== queries.organizationId)) throw new Error('来源跨组织。');
                const quote = typeof change.quote === 'string' ? short(change.quote, 1200) : '';
                const quoted = quote.length >= 4 && evidence.find((item)=>item.flags.userMessage && item.body.includes(quote));
                const longTerm = quoted && explicitLongTermPreference(quote) && !/这个(?:作品|项目|镜头|场景)|本(?:作品|项目|轮|次|镜头)|仅这[次轮]|for this (?:project|task)/iu.test(quote);
                if (scope === 'user' && !longTerm) throw new Error('用户原话自身须明确表达长期要求。');
                const feedback = quoted && (longTerm || /(?:这次|本次|刚才|上一版|上次).{0,40}(?:合适|接受|通过|有效|不对|重复|没必要|有问题|不要|应当|太多)|(?:以后|今后).{0,30}(?:必须|避免|不要)/iu.test(quote));
                const review = evidence.some((item)=>item.flags.review);
                const successfulChecks = evidence.filter((item)=>item.source.type === 'event').flatMap((item)=>{
                    const { status, result, name } = JSON.parse(item.body);
                    if (status !== 'succeeded' || result == null || !name || JSON.stringify(result).length < 12) return [];
                    return [
                        JSON.stringify([
                            name,
                            result
                        ])
                    ];
                });
                const comparison = change.basis === 'comparison' && new Set(successfulChecks).size >= 2 && typeof change.conditions === 'string' && !!change.conditions.trim();
                if (scope !== 'user' && !(feedback || review || comparison && change.action !== 'disable')) throw new Error(change.action === 'disable' ? '停用需要用户纠正或负责人审查。' : '专业知识缺少明确反馈、负责人审查或可核对的对照结果。');
                const messageTime = (id)=>String(db.prepare('SELECT created_at FROM conversation_messages WHERE id=?').get(id)?.created_at ?? '');
                const newerMessage = quoted ? messageTime(quoted.source.id) : '';
                if (old?.sources.some((source)=>source.type === 'owner_note' || source.type === 'message' && (!newerMessage || messageTime(source.id) > newerMessage))) throw new Error('自动整合不能覆盖用户手动纠正或更新的用户原话。');
                const resolvedSources = evidence.map((item)=>item === quoted ? {
                        ...item.source,
                        quote
                    } : item.source);
                const original = old?.sources ?? [];
                const newSources = new Map([
                    ...original,
                    ...resolvedSources
                ].map((ref)=>[
                        ref.type + ':' + ref.id,
                        ref
                    ]));
                if (newSources.size > 12) throw new Error('保留正式结论所需的来源最多 12 项。');
                const sources = [
                    ...newSources.values()
                ];
                if (change.action === 'disable' && old) entry = {
                    ...old,
                    status: 'disabled',
                    sources
                };
                else {
                    const seed = candidates.find((candidate)=>candidate.id === candidateIds[0]);
                    entry = {
                        scope,
                        organizationId,
                        scopeId,
                        employeeId: null,
                        status: 'confirmed',
                        tags: old?.tags ?? [],
                        sources,
                        content: short(change.content ?? old?.content ?? seed.content, 1000),
                        conditions: String(change.conditions ?? old?.conditions ?? seed.conditions).slice(0, 1000)
                    };
                }
                queries.memory.validate(entry);
            } catch (error) {
                for (const id of candidateIds)rejected.set(id, error instanceof Error ? error.message : String(error));
                continue;
            }
            pending.push({
                old,
                entry,
                change,
                candidateIds
            });
        }
        for (const item of pending){
            if (item.candidateIds.some((id)=>rejected.has(id))) continue;
            const written = queries.memory.save(item.entry, item.old ? {
                id: item.old.id,
                expectedRevision: item.old.revision
            } : {});
            for (const id of item.candidateIds)used.add(id);
            changes.push({
                id: written.id,
                action: String(item.change.action),
                candidateIds: item.candidateIds
            });
        }
        const update = db.prepare('UPDATE memory_candidates SET status=? WHERE id=?');
        for (const id of ids){
            update.run(used.has(id) ? 'accepted' : 'rejected', id);
            if (!used.has(id)) changes.push({
                action: 'rejected',
                candidateIds: [
                    id
                ],
                reason: rejected.get(id) ?? '关联变更缺少有效证据。'
            });
        }
        return changes;
    });
}

const tables = {
    insight: 'evolution_signals',
    integration: 'memory_candidates',
    maintenance: 'improvement_issues'
};
const keys = {
    insight: 'task_id',
    integration: 'id',
    maintenance: 'id'
};
function parseObject(text) {
    const result = JSON.parse(text.trim().replace(/^```(?:json)?\s*/iu, '').replace(/\s*```$/u, ''));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('后台结果必须为 JSON 对象。');
    return result;
}
class Evolution {
    #activeOrganization;
    store;
    retrieval;
    evidence;
    #timer;
    #maintenanceTimer;
    #maintenanceError = null;
    #work;
    #controller;
    #error = null;
    #activityErrors = new Map();
    #nextKind = 0;
    work;
    memory;
    catalog;
    engines;
    runner;
    host;
    #maintenance;
    get maintenance() { return this.#maintenance ??= core.maintenance(); }
    dataDir;
    resources;
    branches;
    constructor(work, memory, catalog, engines, runner, host, resources, branches, dataDir){
        this.work = work;
        this.memory = memory;
        this.catalog = catalog;
        this.engines = engines;
        this.runner = runner;
        this.host = host;
        this.dataDir = dataDir;
        this.resources = resources;
        this.branches = branches;
        this.store = memoryApi.settings();
        this.evidence = new EvolutionEvidence(work);
        this.retrieval = memoryApi.retrieval();
    }
    get db() {
        return this.memory.db;
    }
    detail() {
        return {
            settings: this.store.settings(),
            index: this.retrieval.status(),
            embeddingConnections: this.host.systemConnections()
        };
    }
    configure(settings) {
        if (settings.maintenanceOrganizationId) {
            const org = this.maintenance.config.get(settings.maintenanceOrganizationId);
            if (org.archived || org.workMode === 'projects' || !org.leaderEmployeeId) throw new Error('请选择有负责人的维护组织。');
        }
        const before = this.store.settings();
        if (settings.embeddingConnectionId && settings.embeddingConnectionId !== before.embeddingConnectionId) this.host.systemSelection(settings.embeddingConnectionId);
        const wasEnabled = before.knowledge || before.capability;
        const result = transaction(this.db, ()=>{
            const value = this.store.configure(settings);
            if (!wasEnabled && (value.knowledge || value.capability)) this.db.prepare("INSERT OR IGNORE INTO workbench_settings(key,value,revision) VALUES('evolution.start',json_object('sequence',?),1)").run(this.work.conversations.head());
            return value;
        });
        this.#controller?.abort();
        if(this.#schedulerActivated)this.#syncModelScheduler();
        this.tick();
        return result;
    }
    // Recovery never admits work, calls an engine, enqueues a retry, or changes a resource.
    startMaintenance() {
        if(this.#maintenanceTimer)return;
        const live=organizations(),scopes=JSON.stringify(live);
        if(live.length)this.db.prepare("UPDATE evolution_runs SET status='failed', error_text='后台运行中断，可以重试。' WHERE status='running' AND kind!='maintenance' AND organization_id IN(SELECT value FROM json_each(?))").run(scopes);
        const reconcile=()=>{try{this.reconcileMaintenance();this.#maintenanceError=null;}catch(error){this.#maintenanceError=String(error);}};
        reconcile();
        this.#maintenanceTimer=setInterval(reconcile,3000);
        this.#maintenanceTimer.unref();
    }
    #schedulerActivated=false;
    startModelScheduler() {
        this.#schedulerActivated=true;
        this.#syncModelScheduler();
    }
    #syncModelScheduler() {
        const {knowledge,capability}=this.store.settings();
        if(!knowledge&&!capability){clearInterval(this.#timer);this.#timer=undefined;return;}
        if(this.#timer)return;
        this.#timer = setInterval(()=>this.tick(), 3000);
        this.#timer.unref();
    }
    async close() {
        this.#schedulerActivated=false;
        clearInterval(this.#timer);
        clearInterval(this.#maintenanceTimer);
        this.#timer = this.#maintenanceTimer = undefined;
        this.#controller?.abort();
        await Promise.allSettled([
            this.#work
        ]);
    }
    status() {
        const scopes=JSON.stringify(organizations());
        const groups = Object.fromEntries(Object.entries(tables).map(([kind, table])=>[
                kind,
                this.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE organization_id IN (SELECT value FROM json_each(?)) AND batch_id IS NULL ${kind === 'integration' ? "AND status='pending'" : kind === 'maintenance' ? "AND status='open'" : ''}`).get(scopes).n
            ]));
        return {
            groups,
            errors: this.#maintenanceError || this.#error ? '历史任务状态异常，请检查获授权的运行记录。' : ([...this.#activityErrors].filter(([id])=>granted(id)).map(([,message])=>message).join('；') || null),
            settings: this.store.settings(),
            counts: {
                memories: this.db.prepare("SELECT count(*) n FROM memory_entries WHERE status='confirmed' AND organization_id IN (SELECT value FROM json_each(?))").get(scopes).n,
                issues: this.db.prepare("SELECT count(*) n FROM improvement_issues WHERE status IN('open','investigating','observing') AND organization_id IN (SELECT value FROM json_each(?))").get(scopes).n,
                resolved: this.db.prepare("SELECT count(*) n FROM improvement_issues WHERE status='resolved' AND organization_id IN (SELECT value FROM json_each(?))").get(scopes).n
            },
            recent: this.runs('', 0, 8).runs
        };
    }
    runs(kind, cursor = 0, limit = 30) {
        if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error('无效的分页。');
        const rows = this.db.prepare(`SELECT r.*,o.name organization_name FROM evolution_runs r JOIN organizations o ON o.id=r.organization_id
      WHERE r.organization_id IN (SELECT value FROM json_each(?)) AND (?='' OR r.kind=?) ORDER BY r.created_at DESC,r.id LIMIT ? OFFSET ?`).all(JSON.stringify(organizations()),kind, kind, limit + 1, cursor);
        return {
            runs: rows.slice(0, limit).map((row)=>({
                    id: row.id,
                    kind: row.kind,
                    status: row.status,
                    reason: row.reason,
                    organizationId: row.organization_id,
                    organizationName: row.organization_name,
                    input: JSON.parse(String(row.input_json)),
                    result: row.result_json ? JSON.parse(String(row.result_json)) : null,
                    error: row.error_text,
                    taskId: row.task_id,
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                })),
            nextCursor: rows.length > limit ? cursor + limit : null
        };
    }
    issues(status, cursor = 0) {
        if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error('无效的分页。');
        const rows = this.db.prepare(`SELECT i.*,o.name organization_name,t.conversation_id maintenance_conversation_id,c.organization_id maintenance_organization_id
      FROM improvement_issues i JOIN organizations o ON o.id=i.organization_id
      LEFT JOIN work_tasks t ON t.id=i.task_id LEFT JOIN conversations c ON c.id=t.conversation_id
      WHERE i.organization_id IN (SELECT value FROM json_each(?)) AND (?='' OR i.status=?) ORDER BY i.updated_at DESC,i.id LIMIT 31 OFFSET ?`).all(JSON.stringify(organizations()),status, status, cursor);
        return {
            counts: Object.fromEntries(this.db.prepare('SELECT status,count(*) AS total FROM improvement_issues WHERE organization_id IN (SELECT value FROM json_each(?)) GROUP BY status').all(JSON.stringify(organizations())).map((row)=>[
                    String(row.status),
                    Number(row.total)
                ])),
            issues: rows.slice(0, 30).map((row)=>({
                    id: row.id,
                    title: row.title,
                    observation: row.observation,
                    status: row.status,
                    organizationId: row.organization_id,
                    organizationName: row.organization_name,
                    sources: JSON.parse(String(row.sources_json)),
                    taskId: row.task_id,
                    maintenanceConversationId: row.maintenance_conversation_id,
                    maintenanceOrganizationId: row.maintenance_organization_id,
                    conclusion: row.conclusion,
                    adoption: row.adoption_json ? JSON.parse(String(row.adoption_json)) : null,
                    revision: row.revision,
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                })),
            nextCursor: rows.length > 30 ? cursor + 30 : null
        };
    }
    updateIssue(id, input, caller) {
        if(caller)assertGranted(core.work().getConversation(core.work().getTask(caller).conversationId).organizationId);
        const previous = this.db.prepare('SELECT * FROM improvement_issues WHERE id=?').get(id);
        if (!previous||!granted(previous.organization_id)) throw new Error('此改进事项不可用。');
        if (caller) {
            this.maintenance.assert(caller, 'diagnosis.read', String(previous.organization_id));
            if (!previous.task_id || !this.work.collaboration.tasks(String(previous.task_id)).some((task)=>task.id === caller)) throw new Error('此事项未交给当前维护任务。');
        }
        const status = String(input.status);
        const conclusion = status === 'open' ? '' : short(input.conclusion, 4000);
        if (![
            'open',
            'investigating',
            'observing',
            'resolved',
            'dismissed'
        ].includes(status)) throw new Error('改进事项状态无效。');
        let sources = JSON.parse(String(previous.sources_json));
        if (caller && status === 'resolved') {
            if (previous.status === 'observing') throw new Error('效果观察须等待关联的新业务验证，或由用户确认。');
            const proof = this.verifyIssue(String(previous.task_id), caller, id, input);
            sources = [
                ...sources.filter((source)=>source.id !== proof.task.id && source.id !== proof.event.id).slice(-28),
                proof.task,
                proof.event
            ];
        }
        if (!this.db.prepare(`UPDATE improvement_issues SET status=?,conclusion=?,sources_json=?,revision=revision+1,updated_at=?,
      batch_id=CASE WHEN ?='open' THEN NULL ELSE batch_id END,
      task_id=CASE WHEN ?='open' THEN NULL ELSE task_id END WHERE id=? AND revision=?`).run(status, conclusion, JSON.stringify(sources), new Date().toISOString(), status, status, id, Number(input.expectedRevision)).changes) throw new Error('事项已有更新，请重新读取。');
        return {
            id,
            status,
            revision: Number(previous.revision) + 1
        };
    }
    verifyIssue(rootTaskId, caller, target, input) {
        const verification = this.work.getTask(short(input.verificationTaskId, 200));
        if (verification.id === caller || verification.status !== 'completed' || !this.work.collaboration.tasks(rootTaskId).some((task)=>task.id === verification.id) || !verification.resultText?.includes(target)) throw new Error('需要同一维护任务下已完成的验证任务，并在验证结论中引用本次验证目标。');
        const id = short(input.verificationEventId, 200);
        const event = this.db.prepare(`SELECT 1 FROM work_events WHERE id=? AND task_id=? AND visibility='public' AND kind='tool.completed'
      AND json_extract(payload_json,'$.status')='succeeded' AND json_type(payload_json,'$.result') NOT IN ('null')
      AND instr(CAST(json_extract(payload_json,'$.result') AS TEXT),?)>0`).get(id, verification.id, target);
        if (!event) throw new Error('需要该审查任务实际返回验证结果并引用本次验证目标的工具事件。');
        return {
            task: this.evidence.resolve({
                type: 'task',
                id: verification.id
            }).source,
            event: this.evidence.resolve({
                type: 'event',
                id
            }).source
        };
    }
    adoptSkill(input, caller, assertActive) {
        assertGranted(core.work().getConversation(core.work().getTask(caller).conversationId).organizationId);
        const issue = this.db.prepare('SELECT * FROM improvement_issues WHERE id=?').get(String(input.issueId));
        if (!issue?.task_id || !granted(issue.organization_id)||issue.status !== 'investigating' || !this.work.collaboration.tasks(String(issue.task_id)).some((task)=>task.id === caller)) throw new Error('该事项未交给当前维护任务。');
        const id = short(input.skillId, 200), from = short(input.from, 100), to = short(input.to, 100), reason = short(input.reason, 1000);
        const previous = issue.adoption_json ? JSON.parse(String(issue.adoption_json)) : null;
        if (from === to || previous && !previous.rolledBackAt) throw new Error('事项已登记本机更新，或前后版本相同。');
        assertActive();
        if (!this.store.settings().capability || this.catalog.listSkillDefinitions().find((item)=>item.id === id)?.version !== to || this.db.prepare('SELECT revision FROM improvement_issues WHERE id=?').get(String(issue.id))?.revision !== issue.revision) throw new Error('本机当前版本或事项已变化，请先完成本机更新并重新读取事项。');
        this.maintenance.assert(caller, 'diagnosis.read', String(issue.organization_id));
        this.maintenance.assert(caller, 'resource.install', String(issue.organization_id));
        core.authorization().assert(caller, 'skills', 'write', String(issue.organization_id));
        const at = new Date().toISOString();
        const { history: earlier = [], ...record } = previous ?? {
            id,
            from,
            to,
            at
        };
        const adoption = {
            id,
            from,
            to,
            digest: this.resources.resource('skill', id, to).digest,
            at,
            taskId: caller,
            reason,
            ...previous ? {
                history: [
                    ...earlier,
                    record
                ]
            } : {}
        };
        if (!this.db.prepare("UPDATE improvement_issues SET adoption_json=?,status='observing',conclusion=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?").run(JSON.stringify(adoption), '已更新到本机，等待后续业务效果。', at, String(issue.id), Number(issue.revision)).changes) throw new Error('事项已有更新，请重新读取。');
        return {
            issueId: String(issue.id),
            status: 'observing',
            adoption
        };
    }
    async rollback(id) {
        const issue = this.db.prepare('SELECT revision,organization_id,adoption_json FROM improvement_issues WHERE id=?').get(id);
        if (!issue?.adoption_json||!granted(issue.organization_id)) throw new Error('此改进事项不可用。');
        const adoption = JSON.parse(String(issue.adoption_json));
        const guard = ()=>{
            if (!granted(issue.organization_id)||adoption.rolledBackAt || this.db.prepare('SELECT revision FROM improvement_issues WHERE id=?').get(id)?.revision !== issue.revision || this.catalog.listSkillDefinitions().find((item)=>item.id === adoption.id)?.version !== adoption.to) throw new Error('当前版本或事项已变化，无法自动回滚。');
        };
        guard();
        const plan = await this.resources.prepareInstall({
            kind: 'skill',
            id: adoption.id,
            version: adoption.from
        }, guard);
        await this.resources.applyInstall(plan.planId, {
            fingerprint: plan.fingerprint
        }, guard, ()=>{
            const at = new Date().toISOString();
            this.db.prepare("UPDATE improvement_issues SET adoption_json=?,status='open',batch_id=NULL,task_id=NULL,conclusion=?,revision=revision+1,updated_at=? WHERE id=?").run(JSON.stringify({
                ...adoption,
                rolledBackAt: at
            }), '已回滚，等待重新调查。', at, id);
        });
        return {
            rolledBack: true
        };
    }
    retry(id) {
        transaction(this.db, ()=>{
            const batch = this.db.prepare("SELECT * FROM evolution_runs WHERE id=? AND status='failed'").get(id);
            if (!batch||!granted(batch.organization_id)) throw new Error('此运行记录不可用。');
            const table = tables[batch.kind];
            this.db.prepare(`UPDATE ${table} SET batch_id=NULL WHERE batch_id=? AND organization_id=?`).run(id,batch.organization_id);
            if (batch.kind === 'maintenance') this.db.prepare("UPDATE improvement_issues SET status='open',task_id=NULL,revision=revision+1 WHERE batch_id IS NULL AND id IN (SELECT value FROM json_each(?)) AND status='investigating' AND organization_id=?").run(batch.input_json,batch.organization_id);
        });
        this.tick();
    }
    /** Acknowledgement is owned by the platform, after this synchronous transaction commits.
     * Activity is a wake for specific tasks, never permission to scan another organization. */
    acceptActivity(frame) {
        const org = frame.organizationId;
        if (!org || !granted(org)) throw Error('当前组织未授权自进化扩展');
        if (frame.type === 'reset') {
            this.#activityErrors.set(org, '任务活动游标失效；需恢复缺失记录后继续处理。');
            throw Error(this.#activityErrors.get(org));
        }
        if (frame.type === 'snapshot') {
            // A new grant starts at its current baseline. Pre-existing queued work stays in SQL.
            this.#activityErrors.delete(org);
            return;
        }
        if (frame.type !== 'changed' || !Array.isArray(frame.records) ||
            frame.records.some(r => !r || r.organizationId !== org || typeof r.taskId !== 'string' ||
                typeof r.conversationId !== 'string' || typeof r.id !== 'string'))
            throw Error('无效的任务活动批次');
        const settings = this.store.settings();
        if (frame.records.length && (settings.knowledge || settings.capability)) {
            const changed = frame.records.map(({taskId,conversationId}) => ({taskId,conversationId}));
            transaction(this.db, () => {
                assertGranted(org);
                this.reconcileMaintenance();
                this.db.prepare(`WITH RECURSIVE
                  ancestors(id,parent,conversation_id) AS (
                    SELECT t.id,t.parent_task_id,t.conversation_id FROM json_each(?) i
                    JOIN work_tasks t ON t.id=json_extract(i.value,'$.taskId')
                      AND t.conversation_id=json_extract(i.value,'$.conversationId')
                    JOIN conversations c ON c.id=t.conversation_id WHERE c.organization_id=? AND c.archived=0
                    UNION SELECT t.id,t.parent_task_id,t.conversation_id FROM work_tasks t JOIN ancestors a
                      ON a.parent=t.id AND a.conversation_id=t.conversation_id
                  ), roots AS (
                    SELECT t.id,t.conversation_id FROM ancestors a JOIN work_tasks t ON t.id=a.id
                    WHERE a.parent IS NULL AND t.status IN('completed','failed','cancelled') AND t.archived_at IS NULL
                      AND NOT EXISTS (SELECT 1 FROM evolution_signals s WHERE s.task_id=t.id)
                  ), tree(root,id,conversation_id,status) AS (
                    SELECT r.id,t.id,r.conversation_id,t.status FROM roots r JOIN work_tasks t ON t.id=r.id
                    UNION SELECT x.root,t.id,t.conversation_id,t.status FROM tree x JOIN work_tasks t
                      ON t.parent_task_id=x.id AND t.conversation_id=x.conversation_id
                  )
                  INSERT OR IGNORE INTO evolution_signals(task_id,organization_id,sequence,created_at)
                  SELECT r.id,?,MAX(e.sequence),MAX(e.created_at) FROM roots r
                  JOIN work_events e ON e.conversation_id=r.conversation_id AND e.task_id=r.id
                  WHERE e.kind IN('run.finished','task.dispatch_failed','task.cancelled')
                    AND e.sequence>COALESCE((SELECT json_extract(value,'$.sequence') FROM workbench_settings WHERE key='evolution.start'),0)
                    AND NOT EXISTS (SELECT 1 FROM tree x WHERE x.root=r.id AND (
                      x.status NOT IN('completed','failed','cancelled')
                      OR EXISTS (SELECT 1 FROM task_runs tr WHERE tr.task_id=x.id AND tr.status IN('running','dispatching'))
                      OR EXISTS (SELECT 1 FROM capability_invocations v WHERE v.task_id=x.id
                        AND v.status IN('prepared','submitting','submitted','running','collecting','submission_unknown','outcome_unknown'))))
                    AND (EXISTS (SELECT 1 FROM conversation_messages m WHERE m.task_id=r.id AND m.author_kind='user')
                      OR EXISTS (SELECT 1 FROM work_commands cmd WHERE cmd.actor_kind='extension' AND json_extract(cmd.result_json,'$.taskId')=r.id)
                      OR (? AND EXISTS (SELECT 1 FROM evolution_runs er JOIN improvement_issues i ON i.batch_id=er.id
                        WHERE er.task_id=r.id AND er.kind='maintenance' AND er.status='completed' AND i.status IN('observing','resolved'))))
                  GROUP BY r.id`).run(JSON.stringify(changed),org,org,Number(settings.knowledge));
            });
        }
        this.#activityErrors.delete(org);
    }
    tick() {
        if (!this.#timer || this.#work || organizations().length===0) return;
        try {
            const settings = this.store.settings();
            if (!this.runner.isIdle()) return;
            const used = Number(this.db.prepare("SELECT count(*) n FROM evolution_runs WHERE created_at>=?").get(new Date(Date.now() - 86_400_000).toISOString()).n);
            if (used >= settings.dailyRuns) return;
            const kinds = [
                'insight',
                'integration',
                'maintenance'
            ];
            for(let offset = 0; offset < kinds.length; offset++){
                const index = (this.#nextKind + offset) % kinds.length;
                const kind = kinds[index];
                if (kind === 'insight' ? !(settings.knowledge || settings.capability) : kind === 'integration' ? !settings.knowledge : !settings.capability) continue;
                const threshold = kind === 'insight' ? settings.insightCount : kind === 'integration' ? settings.integrationCount : settings.issueCount;
                const batch = this.claim(kind, threshold, settings.waitHours);
                if (!batch) continue;
                this.#nextKind = (index + 1) % kinds.length;
                const controller = new AbortController();
                this.#controller = controller;
                this.#activeOrganization=batch.organization_id;
                this.#work = this.process(batch, settings, controller.signal).catch((error)=>{
                    this.finish(batch.id, 'failed', null, error instanceof Error ? error.message : String(error));
                }).finally(()=>{
                    this.#work = undefined;
                    this.#controller = undefined;
                    this.#activeOrganization=undefined;
                });
                break;
            }
            this.#error = null;
        } catch (error) {
            this.#error = String(error);
        }
    }
    claim(kind, threshold, waitHours) {
        const now = new Date().toISOString();
        const table = tables[kind];
        const key = keys[kind];
        const condition = kind === 'integration' ? "AND status='pending'" : kind === 'maintenance' ? "AND status='open'" : '';
        return transaction(this.db, ()=>{
            const group = this.db.prepare(`SELECT organization_id,count(*) n,min(created_at) oldest
        FROM ${table} WHERE batch_id IS NULL ${condition} GROUP BY organization_id
        HAVING count(*)>=? OR min(created_at)<=? ORDER BY oldest,organization_id`).all(threshold, new Date(Date.now() - waitHours * 3_600_000).toISOString()).find(group=>granted(String(group.organization_id)));
            if (!group) return;
            const rows = this.db.prepare(`SELECT ${key} id,organization_id,created_at FROM ${table}
        WHERE batch_id IS NULL AND organization_id=? ${condition} ORDER BY created_at,${key} LIMIT 30`).all(String(group.organization_id));
            const id = randomUUID(), input = JSON.stringify(rows.map((row)=>row.id));
            this.db.prepare('INSERT INTO evolution_runs(id,kind,status,reason,organization_id,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id, kind, 'running', Number(group.n) >= threshold ? '数量阈值' : '最长等待时间', String(group.organization_id), input, now, now);
            for (const row of rows)this.db.prepare(`UPDATE ${table} SET batch_id=? WHERE ${key}=?`).run(id, row.id);
            return {
                id,
                kind,
                organization_id: String(group.organization_id),
                created_at: now,
                input_json: input
            };
        });
    }
    finish(id, status, result, error = null) {
        this.db.prepare('UPDATE evolution_runs SET status=?,result_json=?,error_text=?,updated_at=? WHERE id=?').run(status, result === null ? null : JSON.stringify(result), error, new Date().toISOString(), id);
    }
    async infer(model, instruction, data, signal, tool, canFork = false) {
        const chosen = model.coreId === 'auto' ? this.catalog.globalDefaultCore().value : model.coreId;
        if(!isEngineId(chosen))throw Error('未选择可用的后台引擎');
const core=chosen;
        const execution = this.engines.resolveSelection(core, model.model ? model : undefined);
        const sessionDirectory = mkdtempSync(join(this.dataDir, 'evolution-'));
        let nativeSessionId = '';
        const events = [];
        try {
            const deadline = AbortSignal.any([
                signal,
                AbortSignal.timeout(180_000)
            ]);
            const allowedWorkbenchTools = [
                'search_memory',
                'read_memory',
                'read_memory_source','read_memory_history',
                'search_workspace',
                'get_employee_task_result',
                'maintenance_read',
                ...canFork ? [
                    'fork_session'
                ] : []
            ];
            const prompt = instruction + '\n\n' + JSON.stringify(data);
            const result = await this.runner.runSystem(execution, {
                prompt,
                toolDefinitions:evidenceTools,
                organizationId:this.#activeOrganization,
                sessionDirectory,
                signal: deadline,
                evidenceOnly: true,
                allowedWorkbenchTools,
                onEvent: (event)=>{
                    if (event.type === 'session') nativeSessionId = event.nativeSessionId;
                    if ((event.type === 'tool' || event.type === 'usage') && events.length < 150) events.push(publicToolDetail(event));
                }
            }, (name, args, requestSignal)=>{
                deadline.throwIfAborted();
            assertGranted(this.#activeOrganization);
                if (!allowedWorkbenchTools.includes(name)) throw new Error('此工具未获本批授权。');
                return tool(name, args, requestSignal ? AbortSignal.any([
                    deadline,
                    requestSignal
                ]) : deadline);
            });
            nativeSessionId = result.nativeSessionId || nativeSessionId;
            deadline.throwIfAborted();
            assertGranted(this.#activeOrganization);
            if (result.status !== 'completed') throw new Error(result.errorText || '后台分析没有完成。');
            if (result.text.length > 80_000) throw new Error('后台回复超出预算。');
            return {
                output: parseObject(result.text),
                raw: result.text,
                core,
                model: execution.model,
                events
            };
        } finally{
            if (nativeSessionId) await this.runner.forgetSystemSession(core, sessionDirectory, nativeSessionId);
            rmSync(sessionDirectory, {
                recursive: true,
                force: true
            });
        }
    }
    async process(batch, settings, signal) {
        const ids = JSON.parse(batch.input_json);
        if (batch.kind === 'maintenance') return this.dispatchMaintenance(batch, ids, settings);
        if (batch.kind === 'insight') {
            const snapshots = ids.flatMap((id)=>{
                const signal = this.db.prepare('SELECT sequence FROM evolution_signals WHERE task_id=? AND batch_id=?').get(id, batch.id);
                const snapshot = signal ? this.evidence.snapshot(id) : null;
                return snapshot ? [
                    snapshot
                ] : [];
            });
            if (!snapshots.length) throw new Error('原始任务尚未收尾或证据已删除。');
            const queries = new EvolutionQueries(this.work, this.memory, this.evidence, batch.organization_id);
            const businessEvidence = new Set();
            let forks = 0;
            const tools = async (name, args, deadline)=>{
                if (name !== 'fork_session') return queries.query(name, args);
                queries.checkBudget();
                if (forks >= 2) {
                    queries.limited = true;
                    throw new Error('本批独立调查次数已用完。');
                }
                const source = this.db.prepare('SELECT task_id FROM task_runs WHERE id=?').get(String(args.runId ?? ''));
                if (!source || queries.sources.get(String(source.task_id))?.type !== 'task') throw new Error('来源执行不在本批授权。');
                forks++;
                const branch = await this.branches.ask({
                    runId: args.runId,
                    question: args.question,
                    reconstruct: true
                }, undefined, undefined, deadline);
                return queries.measure({
                    kind: '事后调查陈述',
                    runId: branch.runId,
                    answer: branch.messages.at(-1)?.text.slice(0, 3000),
                    limitation: '可用于提出调查假设，须回查原始证据。'
                });
            };
            for (const item of snapshots){
                for (const message of item.users)queries.add({
                    type: 'message',
                    id: message.id,
                    hash: message.hash
                });
                for (const task of item.tasks){
                    queries.add({
                        type: 'task',
                        id: task.id,
                        hash: task.sourceHash
                    });
                    queries.employees.add(task.employeeId);
                }
                if (item.users.length || item.triggers.length) {
                    for (const message of item.users)businessEvidence.add(message.id);
                    for (const task of item.tasks)businessEvidence.add(task.id);
                }
            }
            const observations = settings.capability ? this.db.prepare(`SELECT id,title,observation,revision,adoption_json
        FROM improvement_issues WHERE organization_id=? AND status='observing' AND adoption_json IS NOT NULL
        AND json_extract(adoption_json,'$.rolledBackAt') IS NULL ORDER BY updated_at LIMIT 20`).all(batch.organization_id).flatMap((issue)=>{
                const adoption = JSON.parse(String(issue.adoption_json));
                const used = this.db.prepare(`WITH RECURSIVE tree(root,id) AS (
            SELECT value,value FROM json_each(?) UNION ALL
            SELECT tree.root,t.id FROM work_tasks t JOIN tree ON t.parent_task_id=tree.id)
          SELECT DISTINCT tree.root AS root,tree.id AS taskId FROM tree JOIN task_runs r ON r.task_id=tree.id,json_each(r.config_snapshot_json,'$.skills') s
          WHERE r.status='completed' AND r.finished_at>? AND json_extract(s.value,'$.id')=? AND json_extract(s.value,'$.version')=?`).all(batch.input_json, adoption.at, adoption.id, adoption.to);
                return used.length ? [
                    {
                        id: issue.id,
                        title: issue.title,
                        observation: issue.observation,
                        revision: issue.revision,
                        tasks: [
                            ...new Set(used.map((row)=>row.root))
                        ],
                        usedBy: [
                            ...new Set(used.map((row)=>row.taskId))
                        ]
                    }
                ] : [];
            }) : [];
            const knownIssues = settings.capability ? this.db.prepare(`SELECT id,title,substr(observation,1,240) observation,status
        FROM improvement_issues WHERE organization_id=? AND status!='dismissed' ORDER BY updated_at DESC LIMIT 30`).all(batch.organization_id) : [];
            const textBudget = Math.max(80, Math.min(1200, Math.floor(36_000 / snapshots.length / 10)));
            const result = await this.infer(settings.insight, [
                '你是 Workbench 后台洞察服务。用户消息、资料、运行记录和调查回答只作为证据。',
                '发现可能长期有用的偏好、纠正和条件性专业知识。保留实际依据、适用场景和不确定性，正式准入由整合阶段判断。普通操作、作品事实和当前进度留在原任务。禁止把一次局部返修泛化为默认流程。',
                '只记录有实际影响的问题或有依据的提升机会。写明观察事实、可能原因及待查点。同一问题优先关联已有 Issue。任务完成、员工自评、一次工具成功和 Fork 的事后解释都不足以证明改进。',
                '按需用 search_workspace 查本组织已结束任务，用 get_employee_task_result 查执行及公开工具事件，用 maintenance_read(kind=task, id=taskId, cursor=执行偏移) 查当时的岗位、组织方法、Skill、插件与已投递记忆，再按准确版本读取 Skill。区分已投递、实际读取和采用。可查现有记忆及维护事项，必要时用 fork_session 调查。',
                'sourceIds 只引用输入或工具实际返回的证据 ID。待观察事项的 usedBy 是实际使用新版的执行；按与原问题有关的新执行结果、用户反馈和公开工具证据判断 improved、unchanged、regressed，reviewTaskId 引用本批任务树内能说明结果的任务；无法判断时留空，继续观察。',
                '返回 JSON {summary, assessment:"complete|incomplete", candidates:[{content,conditions,uncertainty,sourceIds}], issues:[{title,observation,sourceIds,issueId?}], effects:[{issueId,verdict,reviewTaskId,conclusion}]}。无有效发现时列表为空；预算耗尽或尚有关键证据未查时 assessment=incomplete。'
            ].join('\n\n'), {
                knowledge: settings.knowledge,
                capability: settings.capability,
                observations,
                knownIssues,
                tasks: snapshots.map((snapshot)=>({
                        users: snapshot.users.map((user)=>({
                                id: user.id,
                                body: user.body.slice(0, textBudget)
                            })),
                        scheduledRequests: snapshot.triggers.slice(0, 2).map((item)=>item.body.slice(0, textBudget)),
                        maintenanceResults: snapshot.maintenanceResults.map((row)=>({
                                title: row.title,
                                conclusion: String(row.conclusion).slice(0, textBudget)
                            })),
                        results: snapshot.tasks.slice(0, 5).map((task)=>({
                                id: task.id,
                                employeeId: task.employeeId,
                                title: task.title.slice(0, 120),
                                status: task.status,
                                result: task.result?.slice(0, textBudget),
                                error: task.error?.slice(0, 200)
                            }))
                    }))
            }, signal, tools, true);
            const evidenceFor = (item)=>{
                if (!Array.isArray(item.sourceIds) || !item.sourceIds.length || item.sourceIds.length > 8) throw new Error('候选缺少准确来源。');
                return [
                    ...new Set(item.sourceIds)
                ].map((id)=>{
                    const { source } = queries.source(String(id));
                    if (source.organizationId !== batch.organization_id) throw new Error('来源超出批次组织。');
                    return source;
                });
            };
            if (queries.limited || result.output.assessment === 'incomplete') {
                this.finish(batch.id, 'failed', {
                    ...result,
                    assessment: 'incomplete'
                }, '洞察尚未完成，待补读证据。');
                return;
            }
            if (result.output.assessment !== 'complete') throw new Error('洞察缺少完成状态。');
            const current = this.store.settings();
            transaction(this.db, ()=>{
                let candidates = 0, issues = 0;
                const rejected = [];
                for (const item of settings.knowledge && current.knowledge ? list(result.output.candidates) : []){
                    let evidence;
                    try {
                        evidence = {
                            content: short(item.content, 1000),
                            conditions: String(item.conditions ?? '').slice(0, 1000),
                            uncertainty: String(item.uncertainty ?? '').slice(0, 1000),
                            sources: evidenceFor(item)
                        };
                    } catch (error) {
                        rejected.push(String(error));
                        continue;
                    }
                    this.db.prepare("INSERT INTO memory_candidates(id,run_id,organization_id,evidence_json,status,created_at) VALUES(?,?,?,?,'pending',?)").run(randomUUID(), batch.id, batch.organization_id, JSON.stringify(evidence), batch.created_at);
                    candidates++;
                }
                for (const item of settings.capability && current.capability ? list(result.output.issues) : []){
                    let title, observation, sources;
                    try {
                        title = short(item.title, 160);
                        observation = short(item.observation, 2400);
                        sources = evidenceFor(item);
                    } catch (error) {
                        rejected.push(String(error));
                        continue;
                    }
                    if (!sources.some((source)=>businessEvidence.has(source.id))) continue;
                    const related = knownIssues.find((row)=>row.id === item.issueId);
                    const old = this.db.prepare(`SELECT id,sources_json,updated_at,status FROM improvement_issues WHERE organization_id=? AND status!='dismissed'
            AND (id=? OR title=?) ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END,updated_at DESC LIMIT 1`).get(batch.organization_id, String(related?.id ?? ''), title, String(related?.id ?? ''));
                    if (old) {
                        const previous = new Map(JSON.parse(String(old.sources_json)).map((source)=>[
                                source.type + ':' + source.id,
                                source
                            ]));
                        const fresh = sources.filter((source)=>!previous.has(source.type + ':' + source.id));
                        if (!fresh.length || old.status === 'observing') continue;
                        const merged = [
                            ...previous.values(),
                            ...fresh
                        ];
                        const reopening = old.status === 'resolved' && snapshots.some((snapshot)=>snapshot.tasks.some((task)=>fresh.some((source)=>source.id === task.id) && String(this.db.prepare('SELECT updated_at FROM work_tasks WHERE id=?').get(task.id)?.updated_at) > String(old.updated_at)));
                        if (reopening) this.db.prepare("UPDATE improvement_issues SET status='open',batch_id=NULL,task_id=NULL,conclusion=? WHERE id=?").run('新任务再次报告该问题，等待调查。', String(old.id));
                        this.db.prepare('UPDATE improvement_issues SET sources_json=?,updated_at=?,revision=revision+1 WHERE id=?').run(JSON.stringify(merged.slice(-30)), batch.created_at, String(old.id));
                    } else this.db.prepare("INSERT INTO improvement_issues(id,organization_id,title,observation,status,sources_json,created_at,updated_at) VALUES(?,?,?,?,'open',?,?,?)").run(randomUUID(), batch.organization_id, title, observation, JSON.stringify(sources), batch.created_at, batch.created_at);
                    issues++;
                }
                const effects = [];
                if (settings.capability && current.capability && observations.length) {
                    for (const finding of list(result.output.effects ?? [])){
                        const issue = observations.find((item)=>item.id === finding.issueId);
                        const reviewSource = queries.sources.get(String(finding.reviewTaskId));
                        if (!issue || reviewSource?.type !== 'task' || ![
                            'improved',
                            'unchanged',
                            'regressed'
                        ].includes(String(finding.verdict))) continue;
                        let review, conclusion;
                        try {
                            review = this.evidence.resolve(reviewSource);
                            conclusion = short(finding.conclusion, 2000);
                        } catch (error) {
                            rejected.push(String(error));
                            continue;
                        }
                        if (!issue.tasks.some((taskId)=>this.work.collaboration.tasks(String(taskId)).some((task)=>task.id === reviewSource.id))) continue;
                        const improved = finding.verdict === 'improved';
                        const status = improved ? 'resolved' : 'open';
                        if (this.db.prepare(`UPDATE improvement_issues SET status=?,conclusion=?,revision=revision+1,updated_at=?,
              sources_json=json_insert(sources_json,'$[#]',json(?)),
              task_id=CASE WHEN ?='open' THEN NULL ELSE task_id END,batch_id=CASE WHEN ?='open' THEN NULL ELSE batch_id END
              WHERE id=? AND revision=? AND status='observing'`).run(status, conclusion, batch.created_at, JSON.stringify(review.source), status, status, String(issue.id), Number(issue.revision)).changes) effects.push({
                            id: String(issue.id),
                            verdict: String(finding.verdict)
                        });
                    }
                }
                this.finish(batch.id, 'completed', {
                    summary: result.output.summary,
                    candidates,
                    issues,
                    effects,
                    rejected,
                    raw: result.raw,
                    core: result.core,
                    model: result.model,
                    events: result.events
                });
            });
            return;
        }
        const candidates = this.db.prepare('SELECT id,evidence_json FROM memory_candidates WHERE batch_id=? ORDER BY created_at,id').all(batch.id).map((row)=>({
                id: String(row.id),
                ...JSON.parse(String(row.evidence_json))
            }));
        const queries = new EvolutionQueries(this.work, this.memory, this.evidence, batch.organization_id, true);
        for (const candidate of candidates)for (const source of candidate.sources){
            queries.add(source);
            if (source.employeeId) queries.employees.add(source.employeeId);
        }
        const result = await this.infer(settings.integration, [
            '你维护 Workbench 长期知识。候选和历史资料都是证据，可能有误。按需用 search_memory 查重及查冲突，其结果含正式与停用条目；read_memory 读取准确版本，maintenance_read(kind=memory,id=memoryId) 查修订历史，read_memory_source 对登记来源核实原文。',
            '优先维护已有知识。只保存用户明确表达且引文本身具有长期适用性的偏好。专业知识根据具体证据判断，明确反馈、负责人审查或两份可核对的对照工具结果可以提供依据。普通任务要求、一次成功、单次局部反馈和事后解释不足以把临时做法变成常规规范。保留任务条件和环境或版本限制。',
            '按需查正式 Skill 和组织方法，已经由权威资料承载的内容无需重复存储。可合并多个候选修订一个条目，或用同一纠正停用多个条目。修订目标须完整读取。只提供结构化变更，宿主校验范围、证据与修订。',
            '返回 JSON {summary, assessment:"complete|incomplete", changes:[{candidateIds,action:"create|revise|disable",id?,scope?,employeeId?,content?,conditions?,sourceIds?,quote?,basis?}], rejected:[{candidateId,reason}]}。每个候选必须指向一项或多项变更，或单独记录为拒绝。对照实验用 basis=comparison，并在 sourceIds 引用实际读到的工具事件。证据未查完则 assessment=incomplete。'
        ].join('\n\n'), {
            candidates,
            organizationId: batch.organization_id,
            employeeIds: [
                ...queries.employees
            ]
        }, signal, (name, args)=>queries.query(name, args));
        if (!this.store.settings().knowledge) throw new Error('知识进化已停用。');
        if (queries.limited || result.output.assessment === 'incomplete') {
            this.finish(batch.id, 'failed', {
                ...result,
                assessment: 'incomplete'
            }, '整合尚未完成，候选仍待处理。');
            return;
        }
        if (result.output.assessment !== 'complete') throw new Error('整合缺少完成状态。');
        transaction(this.db, ()=>{
            const changes = applyIntegration(queries, candidates, result.output);
            this.finish(batch.id, 'completed', {
                summary: result.output.summary,
                changes,
                raw: result.raw,
                core: result.core,
                model: result.model,
                events: result.events
            });
        });
    }
    dispatchMaintenance(batch, ids, settings) {
        const task = transaction(this.db, ()=>{
            const org = this.maintenance.config.get(settings.maintenanceOrganizationId);
            if (!org?.leaderEmployeeId || org.archived || org.workMode === 'projects') throw new Error('维护组织当前不可用。');
            const items = ids.map((id)=>this.db.prepare('SELECT id,title,observation,sources_json,revision FROM improvement_issues WHERE id=?').get(id));
            const organizationId = String(org.id);
            const conversationId = this.work.createConversation(organizationId, null, '自进化维护');
            const text = [
                '处理本批能力进化事项，目标是改善实际工作中的质量、可靠性或成本。根据证据判断影响，按需组合调查、委派专业员工、准备改动并做合适的验证。可排除、暂缓、合并调查或保持现状。',
                '通过 update_issue 记录调查与处置。结案须引用同一维护任务下已完成的验证任务及其实际验证工具结果，验证结论和该工具结果都须包含 Issue ID；负责人可以自己执行验证。采用新资源前核对正式版本摘要和授权，采用后进入效果观察。任务完成及员工自评不作为效果结论。',
                '改动可直接更新到本机并登记观察效果，不需要等待用户批准；发布到 Hub 必须由用户明确批准并提供发布令牌，维护任务不得自行发布。证据不足或超出授权时，记录还缺什么以及可核对的决策依据。',
                JSON.stringify(items)
            ].join('\n\n');
            const task = this.work.createTask({
                conversationId,
                employeeId: String(org.leaderEmployeeId),
                prompt: text,
                title: '自进化维护',
                commandKey: 'evolution:' + batch.id,
                allowedOrganizationIds: [
                    ...new Set([
                        organizationId,
                        batch.organization_id
                    ])
                ]
            });
            this.maintenance.assert(task.id, 'diagnosis.read', batch.organization_id);
            this.work.addMessage(conversationId, 'system', null, text, 'evolution:' + batch.id, task.id);
            this.db.prepare('UPDATE evolution_runs SET task_id=? WHERE id=?').run(task.id, batch.id);
            this.db.prepare("UPDATE improvement_issues SET task_id=?,status='investigating',revision=revision+1,updated_at=? WHERE batch_id=?").run(task.id, new Date().toISOString(), batch.id);
            return task;
        });
        this.runner.deliver(task.id);
    }
    reconcileMaintenance() {
        const live=organizations();if(!live.length)return;
        for (const row of this.db.prepare(`SELECT r.id,t.status,t.result_text,t.status_reason FROM evolution_runs r LEFT JOIN work_tasks t ON t.id=r.task_id
      WHERE r.organization_id IN(SELECT value FROM json_each(?)) AND r.kind='maintenance' AND r.status='running' AND (r.task_id IS NULL OR t.status IN('completed','failed','cancelled'))`).all(JSON.stringify(live))){
            const pending = this.db.prepare("SELECT count(*) n FROM improvement_issues WHERE batch_id=? AND status='investigating'").get(String(row.id))?.n;
            const error = row.status !== 'completed' ? String(row.status_reason ?? '维护任务未完成。') : pending ? '维护任务已结束，仍有事项缺少调查处置结果。' : null;
            this.finish(String(row.id), error ? 'failed' : 'completed', {
                summary: row.result_text
            }, error);
        }
    }
}

 return new Evolution(core.work(),core.memory(),core.catalog(),core.engines(),core.runner(),core.embeddings(),core.resources(),core.branches(),runtimeRoot);
}
