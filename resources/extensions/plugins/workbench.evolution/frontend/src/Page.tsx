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

function EvolutionCenter(props: Props) {
  const [selected, setSelected] = useState<'home' | 'issues' | 'runs'>('home');
  const [run, setRun] = useState<Run | null>(null);
  const [sourceTaskId, setSourceTaskId] = useState('');
  const [activityFilter, setActivityFilter] = useState('');
  const overview = useRead<Overview>(props.request, '/v2/evolution/overview', 0, true);
  const openSource = (id: string) => { setSourceTaskId(id); setActivityFilter('branch'); setSelected('runs'); };
  function navigate(id: typeof selected) { setSelected(id); }
  return <div className="evo-center">
    <header className="evo-header">
      <div><h1>自进化</h1><p>查看工作台学到了什么、改善了什么</p></div>
    </header>
    <nav className="evo-tabs" aria-label="自进化">
      {([['home', '概览'], ['issues', '能力进化'], ['runs', '运行记录']] as const).map(([id, label]) =>
        <button key={id} aria-current={selected === id ? 'page' : undefined} onClick={() => navigate(id)}>{label}</button>)}
    </nav>
    {selected === 'home' ? <OverviewPage {...overview} openRun={entry => { setRun(entry); setActivityFilter(''); navigate('runs'); }} /> :
      selected === 'issues' ? <Issues {...props} onInvestigate={openSource} /> :
      <Runs {...props} initialRun={run} initialKind={activityFilter} sourceTaskId={sourceTaskId} />}
  </div>;
}

function OverviewPage({ data, error, openRun }: { data?: Overview; error?: string; openRun: (entry: Run) => void }) {
  if (!data) return <Feedback error={error} waiting={!error} />;
  return <div className="evo-body">
    <Metrics items={[[ '已确认记忆', data.counts.memories ], ['待分析信号', data.groups.insight ?? 0], ['进行中事项', data.counts.issues], ['已验证改进', data.counts.resolved]]} />
    <section className="evo-panel">
      <h2>运行状态</h2>
      <div className="evo-pipeline">
        <article><h3>统一洞察</h3><p>{data.settings.knowledge || data.settings.capability
          ? `待分析 ${data.groups.insight ?? 0} 条 · 数量阈值 ${data.settings.insightCount}` : '已暂停'}</p></article>
        <article><h3>知识进化</h3><p>{data.settings.knowledge ? `${data.groups.integration ?? 0} 条候选待整合` : '已暂停'}</p></article>
        <article><h3>能力进化</h3><p>{data.settings.capability ? `${data.groups.maintenance ?? 0} 项待维护` : '已暂停'}</p></article>
      </div>
      <Feedback error={data.errors ?? undefined} />
    </section>
    <section><h2>近期动态</h2>
      <div className="evo-feed">
        {data.recent.map(entry => <button key={entry.id} onClick={() => openRun(entry)}>
          <span><strong>{labels[entry.kind]}</strong><small>{entry.organizationName} · {formatTime(entry.updatedAt)}</small>
          {summary(entry.result) && <span className="evo-excerpt">{summary(entry.result)}</span>}</span><Status value={entry.status} />
        </button>)}
      </div>
      <Feedback empty={!data.recent.length ? '暂无后台运行记录。' : undefined} />
    </section>
  </div>;
}

function Issues({ request, disabled, onOpen, onInvestigate }: Props & { onInvestigate: (id: string) => void }) {
  const [status,setStatus] = useState(''), [cursor,setCursor] = useState(0), [id,setId] = useState(''), [refresh,setRefresh] = useState(0);
  const data = useRead<{ issues: Issue[]; counts: Record<string, number>; nextCursor: number | null }>(request, `/v2/evolution/issues?status=${status}&cursor=${cursor}`, refresh, true);
  const selected = data.data?.issues.find(issue => issue.id === id) ?? data.data?.issues[0];
  return <div className="evo-body">
    <div className="evo-title"><div><h2>能力进化</h2><p>调查、改进与效果观察</p></div>
      <DarkSelect aria-label="事项状态" value={status} onChange={value => { setStatus(value); setCursor(0); setId(''); }}>
        <option value="">全部事项</option>{['open','investigating','observing','resolved','dismissed'].map(key => <option key={key} value={key}>{labels[key]}</option>)}
      </DarkSelect>
    </div>
    {data.data?.counts && <Metrics items={[
      ['待调度', data.data.counts.open ?? 0], ['调查与改进', data.data.counts.investigating ?? 0],
      ['效果观察', data.data.counts.observing ?? 0], ['已验证', data.data.counts.resolved ?? 0],
    ]} />}
    <div className="evo-split"><section className="evo-list">
      {data.data?.issues.map(issue => <button className="evo-list-item" aria-pressed={issue.id === selected?.id} key={issue.id} onClick={() => setId(issue.id)}>
        <header><strong>{issue.title}</strong><Status value={issue.status} /></header><span>{issue.organizationName} · {issue.sources.length} 项证据</span>
      </button>)}
      <Feedback error={data.error} waiting={!data.data && !data.error} empty={data.data && !data.data.issues.length ? '暂无改进事项。' : undefined} />
      <Pager cursor={cursor} next={data.data?.nextCursor ?? null} onChange={setCursor} />
    </section>
    {selected && <IssueDetail key={selected.id + ':' + selected.revision} issue={selected} disabled={disabled} request={request} onOpen={onOpen} onInvestigate={onInvestigate} onSaved={() => setRefresh(n => n + 1)} />}
    </div>
  </div>;
}

function IssueDetail({ issue, disabled, request, onOpen, onInvestigate, onSaved }: Pick<Props, 'request' | 'disabled' | 'onOpen'> &
  { issue: Issue; onInvestigate: (id: string) => void; onSaved: () => void }) {
  const [edit,setEdit] = useState(false), [status,setStatus] = useState(issue.status), [conclusion,setConclusion] = useState(issue.conclusion), [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const [confirmRollback, setConfirmRollback] = useState(false);
  async function rollback() {
    setError(''); setBusy(true);
    try {
      await request('POST', `/v2/evolution/issues/${issue.id}/rollback`, {});
      onSaved();
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  async function save() {
    setError(''); setBusy(true);
    try {
      await request('POST', `/v2/evolution/issues/${issue.id}`, { expectedRevision: issue.revision, status, conclusion });
      onSaved();
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  const taskSources = issue.sources.filter((source): source is { type: string; id: string } =>
    !!source && typeof source === 'object' && 'type' in source && source.type === 'task' && 'id' in source && typeof source.id === 'string');
  return <section className="evo-panel evo-detail">
    <header><h2>{issue.title}</h2><Status value={issue.status} /></header>
    <MessageContent text={issue.observation} />
    <ol className="evo-timeline">
      <li><strong>发现</strong><small>{formatTime(issue.createdAt)}</small></li>
      {issue.taskId && <li><strong>维护任务</strong>{issue.maintenanceOrganizationId && issue.maintenanceConversationId && <button className="text-button" onClick={() => onOpen?.(issue.maintenanceOrganizationId!, issue.maintenanceConversationId!)}>查看执行</button>}</li>}
      {issue.adoption && <li><strong>{issue.adoption.rolledBackAt ? '已回滚资源' : '采用资源版本'}</strong>
        <small>{issue.adoption.id} · {issue.adoption.from} → {issue.adoption.to} · {formatTime(issue.adoption.rolledBackAt ?? issue.adoption.at)}</small>
      </li>}
      {issue.adoption?.history?.map((record, index) => <li key={index}><strong>此前采用</strong>
        <small>{record.id} · {record.from} → {record.to} · {formatTime(record.rolledBackAt ?? record.at)}</small>
      </li>)}
      {issue.conclusion && <li><strong>{issue.status === 'observing' ? '效果观察' : '处理结论'}</strong><MessageContent text={issue.conclusion} /></li>}
    </ol>
    {issue.adoption && <Evidence label="资源变更与验证记录">
      <Json value={issue.adoption} />
      {confirmRollback ? <div className="evo-actions"><span>恢复 Skill {issue.adoption.from}？</span>
        <button disabled={disabled || busy} onClick={() => void rollback()}>确认回滚</button>
        <button className="secondary" disabled={busy} onClick={() => setConfirmRollback(false)}>取消</button>
      </div> : !issue.adoption.rolledBackAt &&
        <button className="secondary" disabled={disabled || busy} onClick={() => setConfirmRollback(true)}>回滚版本</button>}
    </Evidence>}
    <Evidence label="调查证据"><Json value={issue.sources} />{taskSources.map(source => <button className="text-button" key={source.id} onClick={() => onInvestigate(source.id)}>调查来源任务 {source.id.slice(0, 8)}</button>)}</Evidence>
    {edit ? <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <DarkSelect aria-label="处理状态" value={status} onChange={value => setStatus(value as Issue['status'])}>
        {['open','investigating','observing','resolved','dismissed'].map(key => <option key={key} value={key}>{labels[key]}</option>)}
      </DarkSelect>
      {status !== 'open' && <label>结论与验证结果<textarea required value={conclusion} onChange={event => setConclusion(event.target.value)} maxLength={4000} rows={3} /></label>}
      <div className="evo-actions"><button disabled={disabled || busy}>保存</button><button className="secondary" type="button" onClick={() => setEdit(false)}>取消</button></div>
    </form> : <button className="secondary" disabled={disabled} onClick={() => setEdit(true)}>更新事项</button>}
    <Feedback error={error} />
  </section>;
}

function Runs({ request, disabled, onOpen, initialRun, initialKind, sourceTaskId }: Props & { initialRun: Run | null; initialKind: string; sourceTaskId: string }) {
  const [kind,setKind] = useState(initialKind), [id,setId] = useState(initialRun?.id ?? ''), [cursor,setCursor] = useState(0), [refresh,setRefresh] = useState(0), [error,setError] = useState('');
  const data = useRead<{ runs: Run[]; nextCursor: number | null }>(request, `/v2/evolution/runs?kind=${kind === 'branch' ? '' : kind}&cursor=${cursor}`, refresh, kind !== 'branch');
  const selected = data.data?.runs.find(entry => entry.id === id) ?? (initialRun?.id === id ? initialRun : null) ?? data.data?.runs[0];
  return <div className="evo-body">
    <div className="evo-title"><h2>运行记录</h2><DarkSelect aria-label="运行类型" value={kind} onChange={value => { setKind(value); setCursor(0); setId(''); }}>
      <option value="">全部运行</option>{['insight','integration','maintenance'].map(key => <option key={key} value={key}>{labels[key]}</option>)}<option value="branch">会话调查</option>
    </DarkSelect></div>
    {kind === 'branch' ? <Branches request={request} disabled={disabled} sourceTaskId={sourceTaskId} /> : <div className="evo-split">
      <section className="evo-list">
        {data.data?.runs.map(entry => <button className="evo-list-item" key={entry.id} aria-pressed={selected?.id === entry.id} onClick={() => setId(entry.id)}>
          <header><strong>{labels[entry.kind]}</strong><Status value={entry.status}/></header><span>{entry.organizationName} · {formatTime(entry.createdAt)}</span>
          {summary(entry.result) && <span>{summary(entry.result)}</span>}
        </button>)}
        <Feedback error={data.error} waiting={!data.data && !data.error} empty={data.data && !data.data.runs.length ? '暂无运行。' : undefined}/>
        <Pager cursor={cursor} next={data.data?.nextCursor ?? null} onChange={setCursor}/>
      </section>
      {selected && <section className="evo-panel evo-detail">
        <header><h2>{labels[selected.kind]}</h2><Status value={selected.status}/></header>
        <p className="muted">{selected.reason} · {selected.organizationName}</p>
        {summary(selected.result) && <MessageContent text={summary(selected.result)} />}
        <Feedback error={selected.error ?? error ?? undefined}/>
        {selected.taskId && <button className="secondary" onClick={() => void request<{ conversationId: string; organizationId?: string }>('GET', `/v2/evolution/tasks/${selected.taskId}/runs`).then(task => onOpen?.(task.organizationId ?? selected.organizationId, task.conversationId)).catch(cause => setError(String(cause)))}>查看关联维护任务</button>}
        <Evidence label="输入证据与任务引用"><Json value={selected.input} /></Evidence>
        {!!selected.result && <Evidence label="处理结果与原始回复"><Json value={selected.result}/></Evidence>}
        {selected.status === 'failed' && <button className="secondary" disabled={disabled} onClick={() => void request('POST', `/v2/evolution/runs/${selected.id}/retry`, {}).then(() => setRefresh(n => n + 1)).catch(cause => setError(String(cause)))}>重新排队</button>}
      </section>}
    </div>}
  </div>;
}

function Branches({ request, disabled, sourceTaskId }: Pick<Props, 'request' | 'disabled'> & { sourceTaskId: string }) {
  const [id,setId] = useState(''), [task,setTask] = useState(sourceTaskId), [lookup,setLookup] = useState(sourceTaskId),
    [runId,setRunId] = useState(''), [question,setQuestion] = useState(''), [refresh,setRefresh] = useState(0), [busy,setBusy] = useState(false), [error,setError] = useState('');
  const data = useRead<{ branches: SessionBranch[] }>(request, '/v2/evolution/branches', refresh);
  const lookupResult = useRead<{ runs?: { id: string; attempt: number; coreId: string; status: string }[] }>(request,
    lookup ? `/v2/evolution/tasks/${encodeURIComponent(lookup)}/runs` : '/v2/evolution/branches');
  const branch = data.data?.branches.find(item => item.id === id);
  const source = runId || lookupResult.data?.runs?.[0]?.id || '';
  async function ask() {
    setBusy(true); setError('');
    try {
      const result = await request<SessionBranch>('POST', '/v2/evolution/branches', { ...(branch ? { branchId: branch.id } : { runId: source }), question });
      setQuestion(''); setId(result.id); setRefresh(n => n + 1);
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  return <div className="evo-split">
    <aside className="evo-list">
      <button className="secondary" disabled={busy} onClick={() => setId('')}>新建调查</button>
      {data.data?.branches.map(item => <button key={item.id} className="evo-list-item" disabled={busy} aria-pressed={item.id === id} onClick={() => setId(item.id)}><strong>{item.title}</strong><span>{labels[item.mode]} · {formatTime(item.updatedAt)}</span></button>)}
      <Feedback error={data.error}/>
    </aside>
    <section className="evo-panel evo-detail">
      <header><h2>{branch?.title ?? '独立会话调查'}</h2>{branch && <Status value={branch.mode}/>}</header>
      {!branch && <form className="evo-toolbar" onSubmit={event => { event.preventDefault(); setLookup(task.trim()); setRunId(''); }}>
        <input value={task} onChange={event => setTask(event.target.value)} placeholder="来源任务 ID" aria-label="来源任务 ID" required/>
        <button className="secondary" disabled={busy}>查找执行</button>
      </form>}
      {!branch && !!lookupResult.data?.runs?.length && <DarkSelect aria-label="来源执行" value={source} onChange={setRunId}>
        {lookupResult.data.runs.map(run => <option key={run.id} value={run.id}>第 {run.attempt} 次执行 · {run.coreId} · {labels[run.status] ?? run.status}</option>)}
      </DarkSelect>}
      {!branch && <Feedback error={lookupResult.error} empty={lookup && lookupResult.data?.runs?.length === 0 ? '没有已结束的执行。' : undefined}/>}
      {branch?.messages.map((message, index) => <article className="evo-branch-message" key={index}><strong>{message.role === 'user' ? '追问' : '调查回复'}</strong><MessageContent text={message.text}/></article>)}
      <form onSubmit={event => { event.preventDefault(); void ask(); }}>
        <label>{branch ? '继续追问' : '调查问题'}<textarea rows={3} maxLength={8000} value={question} onChange={event => setQuestion(event.target.value)} required/></label>
        <button disabled={disabled || busy || !question.trim() || (!branch && !source)}>{busy ? '调查中…' : branch ? '发送追问' : '开始调查'}</button>
      </form>
      <Feedback error={error}/>
    </section>
  </div>;
}

export function Page(props:Props){return <EvolutionCenter {...props}/>;}
