import { useEffect, useState, type FormEvent } from 'react';
type OwnerRequest=<T>(method:string,path:string,body?:unknown)=>Promise<T>;
import type { EvolutionModel, EvolutionSettings } from '@workbench/protocol/evolution';
import type { EngineCatalog } from '@workbench/ui/model-selection';
import { selectionIssue } from '@workbench/ui/model-selection';
import { EnginePicker } from '@workbench/ui/ExecutionPicker';
import { ModelPicker } from '@workbench/desktop/engines/ModelPicker';
import { DarkSelect } from '@workbench/desktop/ui/DarkSelect';
import './MemoryPage.css';

type Detail = {
  settings: EvolutionSettings;
  embeddingConnections: { id: string; name: string }[];
};
export function EvolutionSettingsPanel({ request, engines, organizations, disabled, onPlugins }: {
  request: OwnerRequest; engines: EngineCatalog[]; organizations: { id: string; name: string }[];
  disabled: boolean; onPlugins: () => void;
}) {
  const [detail,setDetail] = useState<Detail | null>(null), [draft,setDraft] = useState<EvolutionSettings | null>(null),
    [autoCore,setAutoCore] = useState('codex'), [busy,setBusy] = useState(false), [error,setError] = useState(''), [saved,setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([request<Detail>('GET', '/v2/evolution/settings'),request<{ defaultCore: { value: string } }>('GET','/v2/settings/core')])
      .then(([value,core]) => {
        if (!active) return;
        setDetail(value); setDraft(value.settings); setAutoCore(core.defaultCore.value === 'auto' ? 'codex' : core.defaultCore.value);
      }).catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, [request]);
  const locked = disabled || busy;
  function update(change: Partial<EvolutionSettings>) {
    setDraft(value => value ? { ...value, ...change } : value); setSaved(false);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || locked) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const result = await request<{ settings: EvolutionSettings }>('POST', '/v2/evolution/settings', draft);
      setDraft(result.settings); setSaved(true);
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  if (!draft) return <p role={error ? 'alert' : 'status'}>{error || '正在读取设置…'}</p>;
  function model(field: 'insight' | 'integration', label: string, value: EvolutionModel) {
    const catalog = engines.find(item => item.id === (value.coreId === 'auto' ? autoCore : value.coreId));
    return <section className="evo-model-row">
      <h3>{label}</h3><div className="execution-settings-row">
      <EnginePicker engines={engines} value={value.coreId} autoCore={autoCore} variant="settings" disabled={locked} label={label}
        onChange={coreId => update({ [field]: { coreId, model: null, reasoningEffort: null } })}/>
      <ModelPicker engine={catalog} value={value} disabled={locked} onChange={selection => update({ [field]: { ...value, ...selection } })}/>
      </div>{selectionIssue(catalog, value) && <small className="task-error">{selectionIssue(catalog, value)}</small>}
    </section>;
  }
  return <form className="evo-body evo-settings" onSubmit={event => void save(event)}>
    <section className="evo-panel">
      <h2>运行模式</h2>
      <label className="evo-check"><span><strong>知识进化</strong><small>提取有依据的候选，批量整合长期记忆。</small></span>
      <input type="checkbox" checked={draft.knowledge} disabled={locked} onChange={event => update({ knowledge: event.target.checked })}/></label>
      <label className="evo-check"><span><strong>能力进化</strong><small>发现改进事项，按批次安排维护组织调查。</small></span>
      <input type="checkbox" checked={draft.capability} disabled={locked} onChange={event => update({ capability: event.target.checked })}/></label>
    </section>
    <section className="evo-panel">
      <h2>后台调度</h2>
      <div className="evo-field-grid">
      {([['insightCount','待分析任务条数',30],['integrationCount','待整合候选条数',30],['issueCount','待维护 Issue 条数',30],['waitHours','最长等待时间（小时）',168],['dailyRuns','24 小时运行预算（次）',100]] as const).map(([key,label,max]) =>
        <label key={key}>{label}<input type="number" min={1} max={max} required value={draft[key] || ''} disabled={locked}
          onChange={event => update({ [key]: Number(event.target.value) })}/></label>)}
      </div>
      <p className="muted">达到各自条数或最长等待时间即可排队。没有新证据时不启动模型。</p>
    </section>
    <section className="evo-panel">
      <h2>执行资源与授权</h2>
      {model('insight', '后台洞察引擎', draft.insight)}
      {model('integration', '记忆整合引擎', draft.integration)}
      <label>进化维护组织<DarkSelect aria-label="进化维护组织" value={draft.maintenanceOrganizationId ?? ''} disabled={locked}
        onChange={value => update({ maintenanceOrganizationId: value || null })}>
        <option value="">请选择</option>{organizations.map(organization => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </DarkSelect></label>

    </section>
    {error && <p className="task-error" role="alert">{error}</p>}
    <div className="evo-actions"><button disabled={locked || (draft.capability && !draft.maintenanceOrganizationId)}>{busy ? '正在保存…' : '保存设置'}</button>
      {saved && <span role="status">已保存</span>}</div>
  </form>;
}
