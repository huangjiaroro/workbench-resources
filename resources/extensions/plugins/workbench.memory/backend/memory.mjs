import {createHash,randomUUID} from 'node:crypto';
import {WorkbenchError} from './packages/workbench-protocol/src/index.ts';
import {isEngineId} from './packages/workbench-protocol/src/engine-id.ts';
export function createMemory(core,granted){
const evidence=core.evidence();
const memoryHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const defaultEvolutionSettings = {
    knowledge: false,
    capability: false,
    insight: {
        coreId: 'auto',
        model: null,
        reasoningEffort: null
    },
    integration: {
        coreId: 'auto',
        model: null,
        reasoningEffort: null
    },
    insightCount: 5,
    integrationCount: 5,
    issueCount: 3,
    waitHours: 24,
    dailyRuns: 12,
    maintenanceOrganizationId: null,
    embeddingConnectionId: null,
    revision: 0
};
function count(value, maximum) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maximum;
}
function model(value) {
    return value && (value.coreId === 'auto' || isEngineId(value.coreId)) && [
        value.model,
        value.reasoningEffort
    ].every((value)=>value === null || typeof value === 'string' && !!value.trim() && value.length <= 300) && (value.model !== null || value.reasoningEffort === null);
}
class EvolutionStore {
    db;
    constructor(db){
        this.db = db;
    }
    settings() {
        const row = this.db.prepare("SELECT value,revision FROM workbench_settings WHERE key='evolution'").get();
        if (!row) return structuredClone(defaultEvolutionSettings);
        const { autoAdoptSkillIds: _retired, ...value } = JSON.parse(String(row.value));
        return {
            ...value,
            revision: Number(row.revision)
        };
    }
    configure(value) {
        if (!value || Object.keys(value).some((key)=>!(key in defaultEvolutionSettings)) || typeof value.knowledge !== 'boolean' || typeof value.capability !== 'boolean' || !model(value.insight) || !model(value.integration) || !count(value.insightCount, 30) || !count(value.integrationCount, 30) || !count(value.issueCount, 30) || !count(value.waitHours, 168) || !count(value.dailyRuns, 100) || ![
            value.maintenanceOrganizationId,
            value.embeddingConnectionId
        ].every((v)=>v === null || typeof v === 'string' && v.length > 0 && v.length <= 200) || value.capability && !value.maintenanceOrganizationId) throw new WorkbenchError('invalid_evolution_settings', '请检查自进化设置及维护组织。', 400);
        const before = this.settings();
        if (before.revision !== value.revision) throw new WorkbenchError('revision_conflict', '自进化设置已经变化，请刷新后重试。', 409);
        const { revision, ...settings } = value;
        this.db.prepare(`INSERT INTO workbench_settings(key,value,revision) VALUES('evolution',?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision`).run(JSON.stringify(settings), revision + 1);
        return this.settings();
    }
}

function isLeaderReviewTask(work, source) {
    try {
        if (source.type !== 'task' || work.getTask(source.id).status !== 'completed') return false;
        return !!work.database().prepare(`SELECT 1 FROM task_runs t JOIN work_tasks k ON k.id=t.task_id
      JOIN employee_sessions s ON s.id=k.employee_session_id JOIN conversations c ON c.id=k.conversation_id
      JOIN organizations o ON o.id=c.organization_id
      WHERE t.task_id=? AND t.status='completed' AND o.leader_employee_id=s.employee_id LIMIT 1`).get(source.id);
    } catch  {
        return false;
    }
}
function explicitLongTermPreference(text) {
    return /(?:记住|记下)(?:我的)?(?:长期偏好|用户偏好)|(?:以后|今后)(?:所有|每个|各个|都)|长期要求|from now on|always/iu.test(text);
}
function publicMemorySource(source) {
    const { organizationId: _organization, projectId: _project, employeeId: _employee, ...reference } = source;
    return source.type === 'file' ? {
        ...reference,
        projectId: source.projectId
    } : reference;
}
function sourceReadHash(source) {
    const { quote: _quote, ...reference } = source;
    return memoryHash(reference);
}
function publicMemory(entry) {
    return {
        ...entry,
        sources: entry.sources.map(publicMemorySource)
    };
}
function memorySourcesAvailable(store, work, entry, visited = new Set()) {
    if(entry.organizationId&&!granted(entry.organizationId))return false;
    if (visited.has(entry.id) || visited.size > 8) return false;
    visited.add(entry.id);
    return entry.sources.every((source)=>{
        try {
            if (source.type === 'owner_note' || source.removedAt) return true;
            let hash;
            if (source.type === 'memory') {
                const parent = store.read(source.id);
                if (parent.revision !== source.revision || parent.status === 'disabled' || !memorySourcesAvailable(store, work, parent, new Set(visited))) return false;
                hash = memoryHash({
                    id: parent.id,
                    revision: parent.revision,
                    content: parent.content,
                    conditions: parent.conditions,
                    status: parent.status
                });
            } else if (source.type === 'message') {
                const row = evidence.message(source.id);
                if (!row) return false;
                hash = memoryHash(row.body);
            } else if (source.type === 'task') {
                const task = work.getTask(source.id);
                if (![
                    'completed',
                    'failed',
                    'cancelled'
                ].includes(task.status)) return false;
                hash = memoryHash({
                    id: task.id,
                    status: task.status,
                    result: task.resultText,
                    error: task.errorText
                });
            } else if (source.type === 'event') {
                const row = evidence.toolEvent(source.id);
                if (!row) return false;
                hash = memoryHash(row);
            } else if (source.type === 'invocation') {
                const row = evidence.invocation(source.id);
                if (!row) return false;
                hash = memoryHash(row);
            } else {
                if (source.type !== 'file' || !source.projectId) return false;
                hash = core.readFileSource( source.projectId, source.id).hash;
            }
            return source.hash === hash;
        } catch  {
            return false;
        }
    });
}
class TaskMemory {
    store;
    work;
    taskId;
    authorization;
    currentUserMessageId;
    constructor(store, work, taskId, currentUserMessageId){
        this.store = store;
        this.work = work;
        this.taskId = taskId;
        this.authorization = core.authorization();
        this.currentUserMessageId = currentUserMessageId;
    }
    context() {
        const context = this.authorization.context(this.taskId), task = this.work.getTask(this.taskId);
        if(!granted(context.organizationId))throw Error("当前组织未授权记忆扩展");
        return {
            ...context,
            employeeId: this.work.sessionEmployeeId(task.employeeSessionId)
        };
    }
    allowed(entry) {
        const context = this.context();
        return this.authorization.allows(this.taskId, 'memory', 'read', entry.organizationId ?? context.organizationId) && (entry.scope === 'user' || entry.organizationId === context.organizationId) && (entry.scope === 'organization' || entry.scope === 'user' || entry.scope === 'employee' && entry.scopeId === context.employeeId);
    }
    assert(entry) {
        if (!this.allowed(entry)) throw new Error('记忆不在本次任务获准范围。');
    }
    read(id) {
        const entry = this.store.read(id);
        this.assert(entry);
        if (entry.status !== 'confirmed' || !this.sourcesAvailable(entry)) throw new Error('该记忆当前不可用于业务任务。');
        return {
            ...publicMemory(entry),
            sourcesAvailable: this.sourcesAvailable(entry)
        };
    }
    maintain(args, assertPermission) {
        const entry = this.store.read(String(args.memoryId ?? ''));
        assertPermission(entry.organizationId ?? this.context().organizationId);
        const reason = String(args.reason ?? '').trim();
        if (!reason || reason.length > 1000) throw new Error('记忆维护需要不超过 1000 字的原因。');
        if (!Number.isSafeInteger(args.expectedRevision) || entry.revision !== args.expectedRevision) throw new Error('记忆已被更新，请重新读取准确修订。');
        const action = String(args.action);
        if (action === 'delete') {
            if (entry.status !== 'disabled') throw new Error('永久删除前先停用该记忆。');
            this.store.remove(entry.id, entry.revision);
            return {
                id: entry.id,
                action,
                deleted: true,
                reason
            };
        }
        let next;
        if (action === 'disable') {
            if (entry.status === 'disabled') throw new Error('该记忆已经停用。');
            next = {
                ...entry,
                status: 'disabled'
            };
        } else if (action === 'revise') {
            next = {
                ...entry,
                content: args.content === undefined ? entry.content : String(args.content),
                conditions: args.conditions === undefined ? entry.conditions : String(args.conditions)
            };
            if (next.content === entry.content && next.conditions === entry.conditions) throw new Error('修订需要实际改变内容或适用条件。');
        } else throw new Error('无效的记忆维护操作。');
        const written = this.store.save(next, {
            id: entry.id,
            expectedRevision: entry.revision,
            taskId: this.taskId
        });
        return {
            id: written.id,
            action,
            status: written.status,
            revision: written.revision,
            reason
        };
    }
    search(args) {
        const context = this.context();
        const scope = args.scope ?? 'organization';
        const scopeId = scope === 'user' ? null : scope === 'organization' ? context.organizationId : context.employeeId;
        const selectedOrg = context.organizationId;
        if (![
            'user',
            'organization',
            'employee'
        ].includes(scope) || args.scopeId && args.scopeId !== scopeId || args.organizationId && args.organizationId !== selectedOrg) throw new Error('记忆检索超出本次任务范围。');
        const page = this.store.list({
            ...args,
            scope,
            organizationId: scope === 'user' ? undefined : selectedOrg,
            scopeId,
            status: 'confirmed',
            limit: 20
        });
        const entries = page.entries.filter((entry)=>this.allowed(entry) && this.sourcesAvailable(entry)).map((entry)=>({
                id: entry.id,
                scope: entry.scope,
                scopeId: entry.scopeId,
                employeeId: entry.employeeId,
                status: entry.status,
                revision: entry.revision,
                tags: entry.tags,
                conditions: entry.conditions,
                summary: entry.content.slice(0, 300),
                updatedAt: entry.updatedAt,
                sourcesAvailable: this.sourcesAvailable(entry)
            }));
        return {
            entries,
            nextCursor: page.nextCursor
        };
    }
    resolve(source) {
        if (source.quote && source.type !== 'message') throw new Error('quote is only supported for original user messages');
        let body, organizationId = null, projectId = null, employeeId = null;
        let hash;
        let userMessage = false;
        const requireHistory = (organization)=>{
            if (!organization) throw new Error('Source not found');
            this.authorization.assert(this.taskId, 'history', 'read', organization);
        };
        if (source.type === 'message') {
            const row = evidence.message(source.id);
            if (!row) throw new Error('Source message not found');
            organizationId = row.organizationId;
            projectId = row.projectId;
            requireHistory(organizationId);
            body = row;
            hash = memoryHash(row.body);
            userMessage = row.authorKind === 'user';
            if (source.quote && !row.body.includes(source.quote)) throw new Error('Memory quote is not in source message');
        } else if (source.type === 'task' || source.type === 'invocation' || source.type === 'event') {
            const taskId = source.type === 'task' ? source.id : String(evidence.sourceTask(source.type,source.id) ?? '');
            const task = this.work.getTask(taskId), conversation = this.work.getConversation(task.conversationId);
            organizationId = String(conversation.organizationId);
            projectId = conversation.projectId ? String(conversation.projectId) : null;
            requireHistory(organizationId);
            if (source.type === 'task') {
                if (![
                    'completed',
                    'failed',
                    'cancelled'
                ].includes(task.status)) throw new Error('Source task is not terminal');
                body = {
                    id: task.id,
                    status: task.status,
                    result: task.resultText,
                    error: task.errorText
                };
            } else if (source.type === 'event') {
                body = evidence.toolEvent(source.id);
            } else {
                body = evidence.invocation(source.id);
            }
            hash = memoryHash(body);
        } else if (source.type === 'memory') {
            const entry = this.store.read(source.id);
            this.assert(entry);
            if (entry.revision !== source.revision || entry.status === 'disabled') throw new Error('Source memory revision is unavailable');
            organizationId = entry.organizationId;
            employeeId = entry.employeeId ?? (entry.scope === 'employee' ? entry.scopeId : null);
            body = entry;
            hash = memoryHash({
                id: entry.id,
                revision: entry.revision,
                content: entry.content,
                conditions: entry.conditions,
                status: entry.status
            });
        } else if (source.type === 'file') {
            if (!source.projectId) throw new Error('File source requires projectId');
            projectId = source.projectId;
            if (!this.authorization.projectAllowed(this.taskId, projectId)) throw new Error('File source unavailable');
            const organizations = evidence.projectOrganizations(projectId);
            organizationId = source.organizationId ?? organizations[0]?.id ?? null;
            const file = core.readFileSource( projectId, source.id);
            hash = file.hash;
            body = file;
        } else throw new Error('Employees cannot use owner notes as evidence');
        if (organizationId) this.authorization.assert(this.taskId, 'memory', 'read', organizationId);
        if (source.hash && source.hash !== hash) throw new Error('Memory source changed; read current source');
        return {
            source: {
                type: source.type,
                id: source.id,
                ...source.version !== undefined ? {
                    version: source.version
                } : {},
                ...source.revision !== undefined ? {
                    revision: source.revision
                } : {},
                ...source.quote ? {
                    quote: source.quote
                } : {},
                hash,
                organizationId,
                projectId,
                employeeId
            },
            body,
            userMessage
        };
    }
    readSource(source) {
        if (!source) {
            if (!this.currentUserMessageId) throw new Error('No user message is bound to this input');
            source = {
                type: 'message',
                id: this.currentUserMessageId
            };
        }
        const result = this.resolve(source);
        if (JSON.stringify(result.body).length > 30000) throw new Error('Source exceeds memory reading budget; use a smaller exact source');
        this.store.db.prepare('INSERT OR IGNORE INTO memory_source_reads VALUES(?,?,?)').run(this.taskId, sourceReadHash(result.source), JSON.stringify(result.source));
        return {
            ...result,
            source: publicMemorySource(result.source),
            body: source.type === 'memory' ? publicMemory(result.body) : result.body
        };
    }
    sourcesAvailable(entry) {
        return memorySourcesAvailable(this.store, this.work, entry);
    }
}

function validateMemoryEmbeddings(value, count) {
    const result = value;
    if (!result || typeof result.model !== 'string' || !result.model || !Number.isSafeInteger(result.dimensions) || result.dimensions < 1 || result.dimensions > 16384 || !Array.isArray(result.vectors) || result.vectors.length !== count || result.vectors.some((vector)=>!Array.isArray(vector) || vector.length !== result.dimensions || vector.some((n)=>typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 3.402823466e38) || !vector.some((n)=>n !== 0))) throw new Error('Invalid memory embedding response');
    return result;
}
function cosine(a, b) {
    let dot = 0, aa = 0, bb = 0;
    for(let i = 0; i < a.length; i++){
        dot += a[i] * b[i];
        aa += a[i] ** 2;
        bb += b[i] ** 2;
    }
    return dot / Math.sqrt(aa * bb);
}
class MemoryRetrieval {
    settings;
    indexError = null;
    #indexOffset = 0;
    memory;
    work;
    host;
    constructor(memory, work, host){
        this.memory = memory;
        this.work = work;
        this.host = host;
        this.settings = new EvolutionStore(memory.db);
    }
    selection() {
        const id = this.settings.settings().embeddingConnectionId;
        return id ? this.host.systemSelection(id) : null;
    }
    status() {
        const total = Number(this.memory.db.prepare("SELECT COUNT(*) AS n FROM memory_entries WHERE status='confirmed'").get().n);
        try {
            const selection = this.selection();
            const indexed = selection ? Number(this.memory.db.prepare(`SELECT COUNT(DISTINCT v.entry_id) AS n FROM memory_vector_chunks v JOIN memory_entries e ON e.id=v.entry_id AND e.revision=v.revision
        WHERE v.index_key=? AND e.status='confirmed'`).get(selection.indexKey).n) : 0;
            return {
                total,
                indexed,
                pending: selection ? Math.max(0, total - indexed) : 0,
                configured: !!selection,
                error: this.indexError
            };
        } catch (error) {
            return {
                total,
                indexed: 0,
                pending: total,
                configured: true,
                error: error instanceof Error ? error.message : String(error)
            };
        }
    }
    async indexNext() {
        const selection = this.selection();
        if (!selection) return false;
        const candidates = this.memory.db.prepare(`SELECT id FROM memory_entries e WHERE status='confirmed' AND NOT EXISTS(
      SELECT 1 FROM memory_vector_chunks v WHERE v.entry_id=e.id AND v.revision=e.revision AND v.index_key=?) ORDER BY e.updated_at,e.id LIMIT 100 OFFSET ?`).all(selection.indexKey, this.#indexOffset);
        const entry = candidates.map((row)=>this.memory.read(row.id)).find((item)=>memorySourcesAvailable(this.memory, this.work, item));
        if (!entry) {
            this.#indexOffset = candidates.length === 100 ? this.#indexOffset + 100 : 0;
            return false;
        }
        const text = `${entry.content}\n适用条件：${entry.conditions}\n标签：${entry.tags.join(' ')}`, chunks = [];
        for(let offset = 0; offset < text.length; offset += 1800)chunks.push(text.slice(offset, offset + 1800));
        const all = [];
        let descriptor;
        for(let offset = 0; offset < chunks.length; offset += 8){
            const batch = chunks.slice(offset, offset + 8), result = validateMemoryEmbeddings(await this.host.invokeSystem('memory.index', `memory:${entry.id}:${entry.revision}:${selection.indexKey}:${offset}`, selection, {
                texts: batch,
                inputType: 'document'
            }, {
                entryId: entry.id
            }), batch.length);
            if (descriptor && (descriptor.model !== result.model || descriptor.dimensions !== result.dimensions)) throw new Error('Embedding model or dimensions changed during indexing');
            descriptor = result;
            all.push(...result.vectors);
        }
        if (this.selection()?.indexKey !== selection.indexKey) return false;
        let current;
        try {
            current = this.memory.read(entry.id);
        } catch  {
            return false;
        }
        if (current.revision !== entry.revision || current.status !== 'confirmed' || !memorySourcesAvailable(this.memory, this.work, current)) return false;
        const existing = this.memory.db.prepare('SELECT model,dimensions FROM memory_vector_chunks WHERE index_key=? LIMIT 1').get(selection.indexKey);
        if (existing && (existing.model !== descriptor.model || existing.dimensions !== descriptor.dimensions)) throw new Error('向量模型或维度发生变化，请更新连接配置后重建索引');
        this.memory.db.exec('SAVEPOINT memory_vectors');
        try {
            this.memory.db.prepare('DELETE FROM memory_vector_chunks WHERE entry_id=?').run(entry.id);
            for (const [part, vector] of all.entries())this.memory.db.prepare('INSERT INTO memory_vector_chunks VALUES(?,?,?,?,?,?,?,?)').run(entry.id, entry.revision, part, selection.indexKey, descriptor.model, descriptor.dimensions, JSON.stringify(vector), new Date().toISOString());
            this.memory.db.exec('RELEASE memory_vectors');
        } catch (error) {
            this.memory.db.exec('ROLLBACK TO memory_vectors; RELEASE memory_vectors');
            throw error;
        }
        this.indexError = null;
        return true;
    }
    async search(taskId, args) {
        const memory = new TaskMemory(this.memory, this.work, taskId), query = String(args.query ?? '').trim(), mode = String(args.mode ?? 'auto');
        if (![
            'auto',
            'keyword',
            'vector'
        ].includes(mode)) throw new Error('Invalid memory search mode');
        const keyword = memory.search(args);
        if (!query || mode === 'keyword') return {
            ...keyword,
            mode: 'keyword',
            vectorStatus: 'not_requested'
        };
        try {
            const selection = this.selection();
            if (!selection) {
                if (mode === 'vector') throw new Error('请在记忆设置中选择向量连接');
                return {
                    ...keyword,
                    mode: 'keyword',
                    vectorStatus: 'not_configured'
                };
            }
            const candidates = [];
            let cursor = 0;
            while(cursor !== null && candidates.length < 2000){
                const page = memory.search({
                    ...args,
                    query: '',
                    cursor
                });
                candidates.push(...page.entries);
                cursor = page.nextCursor;
            }
            const allowed = new Set(candidates.filter((entry)=>entry.sourcesAvailable).map((entry)=>entry.id));
            if (!allowed.size && mode === 'auto') return {
                ...keyword,
                mode: 'keyword',
                vectorStatus: 'no_eligible_memory'
            };
            if (!allowed.size) return {
                entries: [],
                nextCursor: null,
                mode: 'vector',
                vectorStatus: 'no_eligible_memory'
            };
            const rows = this.memory.db.prepare(`SELECT v.entry_id AS entryId,v.revision,v.model,v.dimensions,v.vector_json AS vectorJson FROM memory_vector_chunks v
        JOIN memory_entries e ON e.id=v.entry_id AND e.revision=v.revision WHERE v.index_key=? AND v.entry_id IN (${[
                ...allowed
            ].map(()=>'?').join(',')})
        AND e.status='confirmed'`).all(selection.indexKey, ...allowed);
            const relevant = rows.filter((row)=>allowed.has(row.entryId));
            if (new Set(relevant.map((row)=>row.entryId)).size < allowed.size) {
                if (mode === 'vector') return {
                    entries: [],
                    nextCursor: null,
                    mode: 'vector',
                    vectorStatus: 'pending'
                };
                return {
                    ...keyword,
                    mode: 'keyword',
                    vectorStatus: 'pending'
                };
            }
            const vector = validateMemoryEmbeddings(await this.host.invokeSystem('memory.search', `query:${randomUUID()}`, selection, {
                texts: [
                    query
                ],
                inputType: 'query'
            }, {
                taskId
            }), 1);
            if (this.selection()?.indexKey !== selection.indexKey) throw new Error('向量连接已变化');
            if (relevant.some((row)=>row.model !== vector.model || row.dimensions !== vector.dimensions)) throw new Error('向量模型或维度与记忆索引不匹配');
            const scores = new Map();
            for (const row of relevant){
                const score = cosine(vector.vectors[0], JSON.parse(row.vectorJson));
                if (score > 0.15) scores.set(row.entryId, Math.max(score, scores.get(row.entryId) ?? -1));
            }
            const ordered = [
                ...scores
            ].sort((a, b)=>b[1] - a[1] || a[0].localeCompare(b[0])).flatMap(([id, score])=>{
                try {
                    const entry = this.memory.read(id);
                    if (!memory.allowed(entry) || entry.status !== 'confirmed' || !memorySourcesAvailable(this.memory, this.work, entry)) return [];
                    const original = candidates.find((item)=>item.id === id);
                    if (!original || original.revision !== entry.revision) return [];
                    return [
                        {
                            ...original,
                            score
                        }
                    ];
                } catch  {
                    return [];
                }
            });
            const offset = Number(args.cursor ?? 0);
            return {
                entries: ordered.slice(offset, offset + 20),
                nextCursor: ordered.length > offset + 20 ? offset + 20 : null,
                mode: 'vector',
                vectorStatus: 'ready',
                truncated: cursor !== null
            };
        } catch (error) {
            if (mode === 'vector') throw error;
            return {
                ...memory.search(args),
                mode: 'keyword',
                vectorStatus: 'unavailable',
                detail: error instanceof Error ? error.message : String(error)
            };
        }
    }
}

class MemoryIndexWorker {
    #timer;
    #pending;
    #retryAfter = 0;
    #retrieval;
    #idle;
    constructor(retrieval, idle){
        this.#retrieval = retrieval;
        this.#idle = idle;
    }
    start() {
        if (this.#timer) return;
        this.#timer = setInterval(()=>this.tick(), 3000);
        this.#timer.unref();
    }
    tick() {
        if (!this.#timer || this.#pending || Date.now() < this.#retryAfter) return;
        this.#pending = Promise.resolve().then(async ()=>{
            if (!this.#timer || !this.#idle() || !this.#retrieval.settings.settings().embeddingConnectionId) return;
            await this.#retrieval.indexNext();
        }).catch((error)=>{
            this.#retrieval.indexError = String(error);
            this.#retryAfter = Date.now() + 60_000;
        }).finally(()=>{
            this.#pending = undefined;
        });
    }
    async close() {
        clearInterval(this.#timer);
        this.#timer = undefined;
        await this.#pending;
    }
}

return {TaskMemory,MemoryRetrieval,MemoryIndexWorker,EvolutionStore,memorySourcesAvailable,memoryHash,explicitLongTermPreference,isLeaderReviewTask,publicMemorySource};
}
