import './MemoryPage.css';
import { useEffect, useState, type ReactNode } from 'react';
import { DarkSelect } from '@workbench/desktop/ui/DarkSelect';
import { MessageContent } from '@workbench/ui/MessageContent';
type OwnerRequest=<T>(method:string,path:string,body?:unknown)=>Promise<T>;
import type { MemoryEntry, MemoryScope } from '@workbench/protocol/memory';
import type { EvolutionIssue, EvolutionRun, EvolutionSettings, SessionBranch } from '@workbench/protocol/evolution';
import type { EngineCatalog } from '@workbench/ui/model-selection';

type Run = EvolutionRun & { organizationName: string };
type Issue = EvolutionIssue & { organizationName: string; maintenanceOrganizationId: string | null; maintenanceConversationId: string | null };
type Overview = { groups: Record<string, number>; counts: { memories: number; issues: number; resolved: number }; settings: EvolutionSettings; errors: string | null; recent: Run[] };
type Props = {
  request: OwnerRequest;
  disabled: boolean;
  evolutionEnabled?: boolean;
  memoryEnabled?: boolean;
  organizations: { id: string; name: string }[];
  engines: EngineCatalog[];
  onPlugins: () => void;
  memoryOwner?: { scope: 'organization' | 'employee'; scopeId: string };
  onOpen?: (organizationId: string, conversationId: string, projectId?: string | null) => void;
};
const labels: Record<string, string> = {
  running: '运行中', completed: '已完成', failed: '未完成',
  open: '待调度', investigating: '调查与改进', observing: '效果观察中', resolved: '已验证', dismissed: '已排除',
  confirmed: '使用中', disabled: '已停用',
  insight: '统一洞察', integration: '记忆整合', maintenance: '能力维护', native: '原生会话分支', reconstructed: '基于记录重建',
};
const formatTime = (value: string) => new Date(value).toLocaleString('zh-CN');
const summary = (value: unknown) => {
  if (!value || typeof value !== 'object' || !('summary' in value)) return '';
  return typeof value.summary === 'string' ? value.summary : '';
};

function useRead<T>(request: OwnerRequest, path: string, refresh = 0, live = false) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  useEffect(() => {
    let active = true, loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const data = await request<T>('GET', path);
        if (active) setState({ path, data });
      } catch (cause) {
        if (active) setState({ path, error: String(cause) });
      } finally { loading = false; }
    };
    void load();
    const timer = live ? window.setInterval(() => void load(), 5000) : undefined;
    return () => { active = false; window.clearInterval(timer); };
  }, [request, path, refresh, live]);
  return state.path === path ? state : { path };
}

function Status({ value }: { value: string }) {
  return <span className={`evo-status evo-${value}`}>{labels[value] ?? value}</span>;
}
function Metrics({ items }: { items: [string, number | string][] }) {
  return <dl className="evo-metrics">{items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}
function Evidence({ label, children }: { label: string; children: ReactNode }) {
  return <details className="evo-evidence"><summary>{label}</summary>{children}</details>;
}
function Json({ value }: { value: unknown }) {
  return <pre className="evo-json">{JSON.stringify(value, null, 2)}</pre>;
}
function Feedback({ error, waiting, empty }: { error?: string; waiting?: boolean; empty?: string }) {
  return error ? <p role="alert" className="task-error">{error}</p> :
    waiting || empty ? <p className="evo-empty" role="status">{waiting ? '正在读取…' : empty}</p> : null;
}
function Pager({ cursor, next, onChange }: { cursor: number; next: number | null; onChange: (n: number) => void }) {
  if (!cursor && next === null) return null;
  return <div className="evo-actions"><button className="secondary" disabled={!cursor} onClick={() => onChange(Math.max(0, cursor - 30))}>上一页</button>
    <button className="secondary" disabled={next === null} onClick={() => next !== null && onChange(next)}>下一页</button></div>;
}

type Owner = { label: string; scope?: MemoryScope; scopeId?: string; organizationId?: string; children?: Owner[] };
type Entry = MemoryEntry & { sourcesAvailable?: boolean };
const allMemories: Owner = { label: '全部记忆' };

function MemoryLibrary({ request, disabled, memoryOwner }: Pick<Props, 'request' | 'disabled' | 'memoryOwner'>) {
  const [owner, setOwner] = useState<Owner>(memoryOwner ? { ...memoryOwner, label: '所选归属' } : allMemories), [query,setQuery] = useState(''), [term,setTerm] = useState(''),
    [status,setStatus] = useState('confirmed'), [id,setId] = useState(''), [cursor,setCursor] = useState(0), [refresh,setRefresh] = useState(0);
  const tree = useRead<{ folders: Owner[] }>(request, '/v2/memory/tree');
  const search = new URLSearchParams({ scope: owner.scope ?? 'all', status, term, cursor: String(cursor) });
  if (owner.scopeId) search.set('scopeId', owner.scopeId);
  if (owner.organizationId) search.set('organizationId', owner.organizationId);
  const page = useRead<{ entries: Entry[]; nextCursor: number | null }>(request, '/v2/memory?' + search, refresh);
  const selected = page.data?.entries.find(entry => entry.id === id) ?? page.data?.entries[0];
  useEffect(() => { const timer = window.setTimeout(() => { setCursor(0); setTerm(query); }, 250); return () => window.clearTimeout(timer); }, [query]);
  const choose = (next: Owner) => { setOwner(next); setId(''); setCursor(0); };
  function folder(node: Owner, key: string): ReactNode {
    return node.children ? <details key={key}><summary>{node.label}</summary>{node.children.map((child, index) => folder(child, key + '.' + index))}</details> :
      <button key={key} aria-pressed={node.scope === owner.scope && node.scopeId === owner.scopeId} onClick={() => choose(node)}>{node.label}</button>;
  }
  return <div className="evo-library evo-body">
    <aside className="evo-tree" aria-label="记忆归属">
      <button aria-pressed={owner === allMemories} onClick={() => choose(allMemories)}>全部记忆</button>
      {tree.data?.folders.map((node, index) => folder(node, String(index)))}
      <Feedback error={tree.error} />
    </aside>
    <section className="evo-list">
      <div className="evo-toolbar">
        <input type="search" aria-label="搜索记忆" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder="搜索记忆" />
        <DarkSelect aria-label="记忆状态" value={status} onChange={value => { setStatus(value); setCursor(0); setId(''); }}>
          <option value="confirmed">使用中</option><option value="disabled">已停用</option><option value="all">全部状态</option>
        </DarkSelect>
      </div>
      {page.data?.entries.map(entry => <button key={entry.id} className="evo-list-item" aria-pressed={entry.id === selected?.id} onClick={() => setId(entry.id)}>
        <strong>{entry.content.split('\n')[0]}</strong><span>{entry.conditions || labels[entry.status]}</span>
      </button>)}
      <Feedback error={page.error} waiting={!page.data && !page.error} empty={page.data && !page.data.entries.length ? '暂无符合条件的记忆。' : undefined} />
      <Pager cursor={cursor} next={page.data?.nextCursor ?? null} onChange={setCursor} />
    </section>
    {selected && <MemoryDetail key={selected.id + ':' + selected.revision} entry={selected} request={request} disabled={disabled} onSaved={() => setRefresh(value => value + 1)} />}
  </div>;
}
function MemoryDetail({ entry, request, disabled, onSaved }: { entry: Entry; request: OwnerRequest; disabled: boolean; onSaved: () => void }) {
  const [editing,setEditing] = useState(false), [content,setContent] = useState(entry.content), [conditions,setConditions] = useState(entry.conditions);
  const [basis,setBasis] = useState(''), [busy,setBusy] = useState(false), [error,setError] = useState(''), [history,setHistory] = useState<unknown[]>([]);
  const [remove,setRemove] = useState(false);
  async function save(status: MemoryEntry['status'] | 'deleted') {
    setBusy(true); setError('');
    try {
      await request('POST', `/v2/memory/${entry.id}`, { expectedRevision: entry.revision, status,
        ...(editing ? { content, conditions, correction: basis.trim() } : {}) });
      onSaved(); setEditing(false);
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  return <section className="evo-panel evo-detail">
    <header><h2>记忆详情</h2><Status value={entry.status} /></header>
    {editing ? <form onSubmit={event => { event.preventDefault(); void save('confirmed'); }}>
      <label>内容<textarea value={content} onChange={event => setContent(event.target.value)} rows={5} required maxLength={12000} /></label>
      <label>适用条件<textarea value={conditions} onChange={event => setConditions(event.target.value)} rows={2} maxLength={2000} /></label>
      <label>纠正依据<textarea value={basis} onChange={event => setBasis(event.target.value)} required maxLength={1200} /></label>
      <div className="evo-actions"><button disabled={disabled || busy || !basis.trim()}>保存纠正</button><button type="button" className="secondary" onClick={() => setEditing(false)}>取消</button></div>
    </form> : <>
      <MessageContent text={entry.content} />
      {entry.conditions && <><h3>适用条件</h3><p>{entry.conditions}</p></>}
      {entry.sources.some(source => source.removedAt) && <p className="muted">部分原始来源已删除。</p>}
      {entry.sourcesAvailable === false && <p className="muted">原始来源无法核验。</p>}
      <Evidence label="来源与证据"><Json value={entry.sources} /></Evidence>
      <div className="evo-actions">
        <button className="secondary" disabled={disabled || busy} onClick={() => setEditing(true)}>纠正</button>
        {entry.status !== 'disabled' && <button className="secondary" disabled={disabled || busy} onClick={() => void save('disabled')}>停用</button>}
        <button className="text-button" disabled={disabled || busy} onClick={() => setRemove(!remove)}>删除</button>
        <button className="text-button" onClick={() => void request<{ revisions: unknown[] }>('GET', `/v2/memory/${entry.id}`).then(result => setHistory(result.revisions)).catch(cause => setError(String(cause)))}>修订记录</button>
      </div>
      {remove && <div className="evo-actions"><span>删除这条记忆？</span><button disabled={busy} onClick={() => void save('deleted')}>确认删除</button><button className="secondary" onClick={() => setRemove(false)}>取消</button></div>}
      {!!history.length && <Evidence label="已保存修订"><Json value={history} /></Evidence>}
    </>}
    <Feedback error={error} />
  </section>;
}


export function Page(props:Props){return <div className="evo-center"><header className="evo-header"><h1>长期记忆</h1></header><MemoryLibrary {...props}/></div>;}
