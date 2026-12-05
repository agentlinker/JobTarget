import { ProviderContextFields } from './ModelContextEditor';
import { FieldTip } from './FieldTip';
import { estimatedKB, tokensFromEstimatedKB } from './context-size';
import { useMemo, useState } from 'react';
import { modelOptionsSchema, runtimeSchema, thinkingFormats, type PiModelOptions } from '../core/pi-config';
import { effortSchema, type InferenceCapabilities } from '../core/inference';
import type { CatalogLimits, ModelProfile, ModelProfileInput, ModelProtocol } from '../core/model-settings';
import { providerName } from '../core/provider-presets';
import { refreshCatalog, previewCatalog } from '../model-catalog';
import { resolveLimits, type CatalogEntry } from '../catalog-limits';

export const protocolNames: Record<ModelProtocol, string> = {
  'openai-chat': 'OpenAI Chat Completions',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
};

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function checkJsonObject(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '需填写 JSON 对象（例如 {}）';
    return null;
  } catch {
    return 'JSON 语法有误，请检查括号、引号或逗号';
  }
}

function rowFields(profile?: ModelProfile) {
  const { name, maxTokens, input, reasoningEfforts, compat, ...advanced } = profile?.modelOptions ?? {};
  const reasoningMode = reasoningEfforts === false ? 'disabled' : reasoningEfforts ? 'mapped' : 'inherit';
  const configuredWindow = profile?.context?.configuredWindowTokens;
  return {
    format: compat?.thinkingFormat ?? '',
    support: compat?.supportsReasoningEffort?.toString() ?? '',
    reasoningMode,
    wire: reasoningEfforts || ({} as Record<string, string | null>),
    model: profile?.model ?? '',
    name: name ?? '',
    maxTokens: String(maxTokens ?? ''),
    input: input?.join(',') ?? '',
    advanced: pretty(advanced),
    window: configuredWindow != null ? String(estimatedKB(configuredWindow)) : '',
    limits: profile?.catalogLimits ?? ({} as CatalogLimits),
    efforts: profile?.inferenceCapabilities?.efforts ?? [],
    fast: profile?.inferenceCapabilities?.fast ?? false,
  };
}

function row(profile?: ModelProfile) {
  return { key: crypto.randomUUID(), savedId: profile?.id, ...rowFields(profile) };
}
type Row = ReturnType<typeof row>;
type StatusFilter = 'all' | 'ready' | 'unverified' | 'unsaved';

interface ModelProbes {
  test: (model: ModelProfile, capabilities: boolean) => Promise<void>;
  cancel: () => Promise<void>;
  testing: string | null;
  cancelling: boolean;
  error: { id: string; message: string } | null;
  retry?: () => Promise<void>;
}

function mergeCatalog(rows: Row[], entries: CatalogEntry[], endpoint: string) {
  const incoming = new Map(entries.map(entry => [entry.id, resolveLimits(endpoint, entry)]));
  const merged = rows.filter(r => r.model.trim()).map(r => {
    const limits = incoming.get(r.model.trim());
    incoming.delete(r.model.trim());
    return limits ? { ...r, limits } : r;
  });
  for (const [model, limits] of incoming) merged.push({ ...row(), model, limits });
  return merged.length ? merged : rows;
}

export function ModelEditor({ initial, models, busy, onSave, onCancel, probes, embedded = false }: {
  probes?: ModelProbes;
  initial?: ModelProfile;
  models?: ModelProfile[];
  busy: boolean;
  embedded?: boolean;
  onSave: (input: ModelProfileInput) => void;
  onCancel: () => void;
}) {
  const [id] = useState(initial?.id ?? crypto.randomUUID());
  const [name, setName] = useState(initial?.name ?? '');
  const [protocol, setProtocol] = useState<ModelProtocol>(initial?.protocol ?? 'openai-responses');
  const [baseURL, setBaseURL] = useState(initial?.baseURL ?? 'https://api.openai.com/v1');
  const [rows, setRows] = useState(() => (models?.length ? models.map(row) : [row()]));
  const { defaultContextWindow = 272000, thresholdPercent = 95, defaultMaxTokens, ...otherDefaults } = initial?.runtime ?? {};
  const initialKB = String(estimatedKB(defaultContextWindow));
  const initialThreshold = String(thresholdPercent);
  const initialOutput = String(defaultMaxTokens ?? '');
  const initialRuntime = pretty(otherDefaults);

  const [defaultWindow, setDefaultWindow] = useState(initialKB);
  const [threshold, setThreshold] = useState(initialThreshold);
  const [defaultOutput, setDefaultOutput] = useState(initialOutput);
  const [runtime, setRuntime] = useState(initialRuntime);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [catalog, setCatalog] = useState<string[] | null>(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const endpoint = baseURL.trim().replace(/\/+$/, '');
  const same = initial?.baseURL === endpoint && initial.protocol === protocol;
  const stored = Boolean(initial && same && !apiKey.trim());
  const savedProfiles = useMemo(() => new Map(models?.map(m => [m.id, m])), [models]);
  const connectionUnchanged = stored && runtime === initialRuntime && defaultOutput === initialOutput;
  const runtimeJsonError = checkJsonObject(runtime);

  const idCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const trimmed = r.model.trim();
      if (trimmed) counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
    }
    return counts;
  }, [rows]);

  const rowStates = useMemo(() => {
    return rows.map((r, index) => {
      const { key: _k, savedId, ...fields } = r;
      const saved = savedId ? savedProfiles.get(savedId) : undefined;
      const unchanged = Boolean(saved && connectionUnchanged && JSON.stringify(fields) === JSON.stringify(rowFields(saved)));
      const isReady = Boolean(saved?.capabilitiesTestedAt && unchanged);
      const isUnsaved = !saved || !unchanged || models?.[index]?.id !== savedId;
      return { row: r, index, saved, canTest: unchanged, isReady, isUnsaved };
    });
  }, [rows, savedProfiles, connectionUnchanged, models]);

  const isDirty = !initial
    || !connectionUnchanged
    || name.trim() !== initial.name
    || defaultWindow !== initialKB
    || threshold !== initialThreshold
    || catalog !== null
    || rows.length !== (models?.length ?? 0)
    || rowStates.some(item => item.isUnsaved);

  const counts = {
    all: rowStates.length,
    ready: rowStates.filter(item => item.isReady).length,
    unverified: rowStates.filter(item => !item.isUnsaved && !item.saved?.capabilitiesTestedAt).length,
    unsaved: rowStates.filter(item => item.isUnsaved).length,
  };

  const pageSize = 12;
  const filtered = rowStates.filter(item => {
    const matchesQuery = (item.row.model + ' ' + item.row.name).toLowerCase().includes(search.toLowerCase());
    if (!matchesQuery) return false;
    if (statusFilter === 'ready') return item.isReady;
    if (statusFilter === 'unverified') return !item.isUnsaved && !item.saved?.capabilitiesTestedAt;
    if (statusFilter === 'unsaved') return item.isUnsaved;
    return true;
  });
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);

  function change(key: string, fields: Partial<Row>) {
    setRows(old => old.map(r => (r.key === key ? { ...r, ...fields } : r)));
  }

  function promoteToDefault(key: string) {
    setRows(old => {
      const target = old.find(r => r.key === key);
      return target ? [target, ...old.filter(r => r.key !== key)] : old;
    });
    setPage(0);
  }

  function addModelRow() {
    setRows(old => [...old, row()]);
    setSearch('');
    setStatusFilter('all');
    setPage(Math.floor(rows.length / pageSize));
  }

  async function refresh() {
    setFetching(true);
    setError('');
    try {
      const entries = await (stored && initial ? refreshCatalog(initial) : previewCatalog(endpoint, protocol, apiKey.trim()));
      setRows(previous => mergeCatalog(previous, entries, endpoint));
      setCatalog(entries.map(e => e.id));
      setSearch('');
      setStatusFilter('all');
      setPage(0);
    } catch (e) {
      setError(String(e));
    } finally {
      setFetching(false);
    }
  }

  function save() {
    const names = rows.map(r => r.model.trim());
    try {
      if (names.some(n => !n) || new Set(names).size !== names.length) throw Error('请填写不重复的模型 ID');
      const defaults = runtimeSchema.parse({
        ...JSON.parse(runtime),
        defaultContextWindow: tokensFromEstimatedKB(Number(defaultWindow)),
        thresholdPercent: Number(threshold),
        defaultMaxTokens: defaultOutput ? Number(defaultOutput) : undefined,
      });
      if (defaults.transport?.startsWith('websocket') && protocol !== 'openai-responses') throw Error('此协议仅支持 SSE');
      if (!apiKey.trim() && !same && !defaults.apiKeyEnv) throw Error('请填写密钥或凭据环境变量名');
      const options: Record<string, PiModelOptions> = Object.create(null);
      const caps: Record<string, InferenceCapabilities> = Object.create(null);
      rows.forEach((r, i) => {
        if (r.reasoningMode === 'mapped' && !r.efforts.length) throw Error('请为 ' + names[i] + ' 至少选择一个思考档位');
        const reasoningEfforts = r.reasoningMode === 'disabled'
          ? false
          : r.reasoningMode === 'mapped'
            ? Object.fromEntries(r.efforts.map(level => [level, r.wire[level]?.trim() || (level === 'off' ? null : level)]))
            : undefined;
        const compat = r.format || r.support
          ? { thinkingFormat: r.format || undefined, supportsReasoningEffort: r.support ? r.support === 'true' : undefined }
          : undefined;
        const item = modelOptionsSchema.parse({
          ...JSON.parse(r.advanced),
          compat,
          reasoningEfforts,
          name: r.name.trim() || undefined,
          maxTokens: r.maxTokens ? Number(r.maxTokens) : undefined,
          input: r.input ? r.input.split(',') : undefined,
        });
        if (Object.values(item).some(v => v !== undefined)) options[names[i]] = item;
        caps[names[i]] = {
          fast: r.fast,
          efforts: item.reasoningEfforts === false ? [] : item.reasoningEfforts ? Object.keys(item.reasoningEfforts).map(k => effortSchema.parse(k)) : r.efforts,
        };
      });
      onSave({
        id,
        name,
        protocol,
        baseURL: endpoint,
        model: names[0],
        models: names,
        expectedVersion: initial?.version ?? 0,
        apiKey: apiKey.trim() || null,
        runtime: defaults,
        modelCapabilities: caps,
        modelOptions: options,
        modelWindows: Object.fromEntries(rows.map((r, i) => [names[i], r.window ? tokensFromEstimatedKB(Number(r.window)) : null])),
        catalogLimits: Object.fromEntries(rows.map((r, i) => [names[i], r.limits])),
        ...(catalog ? { catalogIds: catalog } : {}),
      });
    } catch (e) {
      setError(String(e));
    }
  }

  function invalidate() {
    setCatalog(null);
    setRows(old => old.map(r => ({ ...r, limits: {} })));
  }

  const detectedProvider = providerName(baseURL);

  return <form className={embedded ? 'form model-editor-form' : 'card form model-editor-form'} onSubmit={e => { e.preventDefault(); save(); }}>
    {!embedded && <div className="section-heading">
      <div className="field-label">
        <h2>{initial ? '编辑模型配置' : '添加模型配置'}</h2>
        <FieldTip text="配置服务连接与下方可用模型清单；修改地址、协议或单模型参数后需先保存再执行连接测试。" />
      </div>
      <div className="page-header-meta">
        <span className="badge badge-accent">模型厂商 · {detectedProvider}</span>
        {initial && <span className={isDirty ? 'badge badge-warn' : 'badge badge-success'}>{isDirty ? '有未保存修改' : '配置已同步'}</span>}
      </div>
    </div>}

    {embedded && <div className="page-header-meta">
      <span className="badge badge-accent">识别厂商 · {detectedProvider}</span>
      <FieldTip text="远程接口须使用 HTTPS；本机服务可使用 http://localhost 或 http://127.0.0.1。" />
    </div>}

    <fieldset disabled={busy || fetching} className="connection-panel stack">
      <legend>服务连接与默认容量</legend>

      <div className="form-row">
        <label>
          <span className="field-label">连接名称</span>
          <input required placeholder="例如：OpenAI 主力连接 / 公司网关" value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          <span className="field-label">
            协议
            <FieldTip text="选择目标接口兼容的请求协议。更改协议会清空未保存的模型目录缓存并要求重新验证。" />
          </span>
          <select aria-label="模型协议" value={protocol} onChange={e => { setProtocol(e.target.value as ModelProtocol); invalidate(); }}>
            {Object.entries(protocolNames).map(([pid, label]) => <option key={pid} value={pid}>{label}</option>)}
          </select>
        </label>
      </div>

      <div className="form-row">
        <label>
          <span className="field-label">
            Base URL
            <FieldTip text="OpenAI 官方填 https://api.openai.com/v1，Anthropic 官方填 https://api.anthropic.com；兼容网关请填写接口根路径。" />
          </span>
          <input required type="url" aria-label="接口地址" placeholder="https://api.openai.com/v1" value={baseURL} onChange={e => { setBaseURL(e.target.value); invalidate(); }} />
        </label>
        <label>
          <span className="field-label">
            API Key
            <FieldTip align="end" text={same && initial?.hasKey ? '当前已保存密钥，留空即可继续使用原密钥；更换接口地址或协议时须重新填写。也可在高级参数配置 apiKeyEnv。' : '密钥仅保存在本机私有数据库；若不落盘保存，可在下方高级参数配置 apiKeyEnv 环境变量名。'} />
          </span>
          <div className="input-with-action">
            <input aria-label="API Key" type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false}
              value={apiKey} placeholder={same ? '留空保留已保存密钥' : '填写密钥'}
              onChange={e => { setApiKey(e.target.value); setCatalog(null); }} />
            <button type="button" className="key-visibility-btn" aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              disabled={!apiKey} onClick={() => setShowKey(v => !v)}>
              {showKey ? '隐藏' : '显示'}
            </button>
          </div>
        </label>
      </div>

      <div className="capacity-grid">
        <ProviderContextFields kilobytes={defaultWindow} threshold={threshold} onWindowChange={setDefaultWindow} onThresholdChange={setThreshold} />
        <label>
          <span className="field-label">
            默认最大输出（tokens）
            <FieldTip align="end" text="单模型未单独配置 maxTokens 且目录无输出上限时采用；留空则按任务默认预算分配。" />
          </span>
          <input type="number" min="1" step="1" value={defaultOutput} placeholder="留空按任务预算" onChange={e => setDefaultOutput(e.target.value)} />
        </label>
      </div>

      <details className="model-subdrawer">
        <summary>
          <span className="task-summary-row">
            <span>连接高级运行参数（JSON）</span>
            {runtime !== '{}' && <span className={runtimeJsonError ? 'badge badge-danger' : 'badge badge-accent'}>{runtimeJsonError ? 'JSON 有误' : '已自定义'}</span>}
          </span>
        </summary>
        <label>
          <span className="field-label">
            运行参数（JSON）
            <FieldTip text="支持字段：apiKeyEnv、reasoning、thinkingBudgets、compat、headers、cacheRetention、transport、timeoutMs、streamIdleTimeoutMs、websocketConnectTimeoutMs、retryPolicy。" />
          </span>
          <textarea className="code-textarea" aria-label="连接默认配置" rows={4} spellCheck={false} value={runtime} onChange={e => setRuntime(e.target.value)} />
        </label>
        {runtimeJsonError && <small className="danger-text">{runtimeJsonError}</small>}
      </details>

      <div className="catalog-sync-bar">
        <span className="field-label">
          <strong>同步服务商模型目录</strong>
          <FieldTip text="请求当前连接 /models 接口获取可访问模型列表，优先采用接口返回的容量，未返回时按精确公开模型 ID 补齐容量；已有手动配置会保留。" />
        </span>
        <div className="button-row">
          {catalog && <span className="badge badge-success" role="status">目录共 {catalog.length} 个模型，已合并到下方配置。</span>}
          <button type="button" disabled={!stored && !apiKey.trim()} onClick={() => void refresh()}>{fetching ? '正在刷新…' : '刷新模型列表'}</button>
        </div>
      </div>
    </fieldset>

    {error && <p role="alert" className="error">{error}</p>}

    <section className="models-workbench stack">
      <div className="section-heading">
        <div className="field-label">
          <h3>模型列表与能力声明（{rows.length}）</h3>
          <FieldTip text={probes ? '首行作为此连接默认模型。留空项优先继承目录值，再回退连接默认值。进入教练对话前须通过「测试流式与工具」（发送两轮合成工具调用，可能产生极少量费用）。' : '首行作为此连接默认模型。留空项优先继承目录值，再回退到上方连接默认值。'} />
        </div>
        <button type="button" aria-label="新增一行模型" disabled={busy || fetching} onClick={addModelRow}>＋ 模型</button>
      </div>

      {(rows.length > 1 || search || statusFilter !== 'all') && <div className="models-workbench-toolbar">
        <label className="models-search-label">
          <span>查找模型配置</span>
          <input type="search" placeholder="搜索模型 ID 或显示名称…" disabled={busy || fetching} value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
        </label>
        {initial && <div className="filter-bar" role="tablist" aria-label="模型状态筛选">
          {([
            ['all', `全部 (${counts.all})`],
            ['ready', `已就绪 (${counts.ready})`],
            ['unverified', `待验证 (${counts.unverified})`],
            ['unsaved', `待保存 (${counts.unsaved})`],
          ] as const).map(([key, label]) => <div
            key={key}
            role="tab"
            tabIndex={0}
            aria-selected={statusFilter === key}
            className={statusFilter === key ? 'filter-pill filter-pill-active' : 'filter-pill'}
            onClick={() => { setStatusFilter(key); setPage(0); }}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setStatusFilter(key); setPage(0); } }}
          >{label}</div>)}
        </div>}
      </div>}

      {!filtered.length && <div className="attempt">
        <p className="muted">当前筛选条件下没有匹配的模型配置。</p>
      </div>}

      <div className="model-rows-list">
        {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(({ row: r, index, saved, canTest }) => {
          const active = Boolean(saved && probes?.testing === saved.id);
          const isDefault = index === 0;
          const isDuplicate = Boolean(r.model.trim() && (idCounts.get(r.model.trim()) ?? 0) > 1);
          const advJsonError = checkJsonObject(r.advanced);
          const hasCustomAdv = Boolean(r.name.trim() || r.input || r.format || r.support || r.advanced.trim() !== '{}');
          const catalogWindowKB = r.limits.contextWindow != null ? estimatedKB(r.limits.contextWindow) : null;
          const windowTip = catalogWindowKB != null
            ? `留空将继承目录窗口 ${catalogWindowKB.toLocaleString('zh-CN', { maximumFractionDigits: 3 })} KB；手动填写可覆盖。`
            : '留空时优先继承目录窗口，未提供时使用上方默认上下文窗口。';
          const outputTip = r.limits.maxTokens
            ? `留空将继承目录上限 ${r.limits.maxTokens.toLocaleString()}；手动填写可覆盖。`
            : '留空时优先继承目录上限，未提供时使用连接默认最大输出。';

          return <div className={isDefault ? 'model-editor-item model-editor-item-default' : 'model-editor-item'} key={r.key}>
            <fieldset className="model-config-row" disabled={busy || fetching}>
              <div className="model-item-head">
                <div className="page-header-meta">
                  <span className={isDefault ? 'badge badge-accent' : 'badge'}>{isDefault ? '默认模型' : `模型 #${index + 1}`}</span>
                  {initial && (
                    !saved ? <span className="badge badge-warn">新增待保存</span>
                      : !canTest ? <span className="badge badge-warn">已修改 · 待保存</span>
                        : saved.capabilitiesTestedAt ? <span className="badge badge-success">已验证可用</span>
                          : saved.textTestedAt ? <span className="badge">仅文本通过</span>
                            : <span className="badge">待验证</span>
                  )}
                  {isDuplicate && <span className="badge badge-danger">模型 ID 重复</span>}
                </div>
                <div className="button-row">
                  {!isDefault && <button type="button" className="text-button" onClick={() => promoteToDefault(r.key)}>设为默认</button>}
                  <button type="button" className="text-button danger" disabled={rows.length === 1} onClick={() => setRows(rows.filter(v => v.key !== r.key))}>移除</button>
                </div>
              </div>

              <div className="model-fields-grid">
                <label>
                  <span className="field-label">{isDefault ? '默认模型 ID' : '模型 ID'}</span>
                  <input required aria-label="模型 ID" className={isDuplicate ? 'input-invalid' : undefined} placeholder="例如 gpt-5.4 / claude-sonnet-4-6"
                    value={r.model} onChange={e => change(r.key, { model: e.target.value, limits: {} })} />
                </label>
                <label>
                  <span className="field-label">
                    上下文窗口（KB）
                    <FieldTip text={windowTip} />
                  </span>
                  <input aria-label="上下文窗口" type="number" min="0.001" step="0.001" value={r.window}
                    placeholder={catalogWindowKB != null ? String(catalogWindowKB) : '继承默认'}
                    onChange={e => change(r.key, { window: e.target.value })} />
                </label>
                <label>
                  <span className="field-label">
                    最大输出（tokens）
                    <FieldTip text={outputTip} />
                  </span>
                  <input aria-label="最大输出 maxTokens" type="number" min="1" step="1" value={r.maxTokens}
                    placeholder={r.limits.maxTokens ? String(r.limits.maxTokens) : '继承默认'}
                    onChange={e => change(r.key, { maxTokens: e.target.value })} />
                </label>
                <div className="fast-control-wrap">
                  <label className={r.fast ? 'check model-fast-pill model-fast-pill-on' : 'check model-fast-pill'}>
                    <input type="checkbox" checked={r.fast} onChange={e => change(r.key, { fast: e.target.checked })} />Fast
                  </label>
                  <FieldTip align="end" text="声明该模型支持服务商原生快速/优先档位（如 priority / speed=fast），开启后可在聊天框按需启用，可能产生额外费用。" />
                </div>
              </div>

              <div className="model-drawers-row">
                <details className="model-subdrawer">
                  <summary>
                    <span className="task-summary-row">
                      <span>思考强度{r.reasoningMode === 'disabled' ? ' · 关闭' : r.efforts.length ? ' · ' + r.efforts.join(', ') : ' · 未开放可选档位'}</span>
                      {r.reasoningMode === 'mapped' && <span className="badge badge-accent">自定义映射</span>}
                    </span>
                  </summary>
                  <div className="stack">
                    <div className="section-heading">
                      <label style={{ minWidth: 220 }}>
                        <span className="field-label">
                          思考档位模式
                          <FieldTip text="勾选此模型支持的推理强度档位后，聊天框才开放对应选项。兼容网关参数名不同时可选「自定义档位映射」。" />
                        </span>
                        <select value={r.reasoningMode} onChange={e => change(r.key, { reasoningMode: e.target.value })}>
                          <option value="inherit">使用服务商参数</option>
                          <option value="mapped">自定义档位映射</option>
                          <option value="disabled">关闭思考</option>
                        </select>
                      </label>
                      {r.reasoningMode !== 'disabled' && <div className="effort-presets">
                        <span role="button" tabIndex={0} className="quick-link" onClick={() => change(r.key, { efforts: ['low', 'medium', 'high'] })}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); change(r.key, { efforts: ['low', 'medium', 'high'] }); } }}>
                          常用三档 (low/medium/high)
                        </span>
                        {r.efforts.length > 0 && <span role="button" tabIndex={0} className="quick-link" onClick={() => change(r.key, { efforts: [] })}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); change(r.key, { efforts: [] }); } }}>
                          清空已选
                        </span>}
                      </div>}
                    </div>
                    {r.reasoningMode !== 'disabled' && <>
                      <div className="effort-chips-grid">
                        {effortSchema.options.map(x => <label className={r.efforts.includes(x) ? 'check effort-chip effort-chip-on' : 'check effort-chip'} key={x}>
                          <input type="checkbox" checked={r.efforts.includes(x)}
                            onChange={e => change(r.key, { efforts: e.target.checked ? [...r.efforts, x] : r.efforts.filter(v => v !== x) })} />{x}
                        </label>)}
                      </div>
                      {r.reasoningMode === 'mapped' && r.efforts.length > 0 && <div className="wire-mapping-grid">
                        {r.efforts.map(x => <label key={x}>
                          <span>{x} → 服务端参数值</span>
                          <input value={r.wire[x] ?? ''} placeholder={x === 'off' ? '留空表示省略参数' : x}
                            onChange={e => change(r.key, { wire: { ...r.wire, [x]: e.target.value } })} />
                        </label>)}
                      </div>}
                    </>}
                  </div>
                </details>

                <details className="model-subdrawer">
                  <summary>
                    <span className="task-summary-row">
                      <span>名称、输入类型及协议参数</span>
                      <span className="page-header-meta">
                        {r.name.trim() && <span className="badge">{r.name.trim()}</span>}
                        {r.input === 'text,image' && <span className="badge badge-accent">文本 + 图片</span>}
                        {hasCustomAdv && !r.name.trim() && r.input !== 'text,image' && <span className="badge">已配置</span>}
                      </span>
                    </span>
                  </summary>
                  <div className="stack">
                    <div className="form-row">
                      <label>
                        <span className="field-label">
                          显示名称（name）
                          <FieldTip text="在聊天框模型选择器中展示的别名；留空默认显示模型 ID。" />
                        </span>
                        <input placeholder="留空默认显示模型 ID" value={r.name} onChange={e => change(r.key, { name: e.target.value })} />
                      </label>
                      <label>
                        <span className="field-label">
                          输入模态（input）
                          <FieldTip align="end" text="启用「文本和图片」后才允许向该模型发送图片附件；未配置时继承内置目录声明。" />
                        </span>
                        <select value={r.input} onChange={e => change(r.key, { input: e.target.value })}>
                          <option value="">继承目录</option>
                          <option value="text">文本</option>
                          <option value="text,image">文本和图片</option>
                          {r.input && !['text', 'text,image'].includes(r.input) && <option value={r.input}>{r.input}</option>}
                        </select>
                      </label>
                    </div>
                    {protocol === 'openai-chat' && <div className="form-row">
                      <label>
                        <span className="field-label">
                          思考参数格式
                          <FieldTip text="针对 OpenRouter、Qwen、DeepSeek 等 Chat Completions 兼容服务的思考字段格式（compat.thinkingFormat）。" />
                        </span>
                        <select value={r.format} onChange={e => change(r.key, { format: e.target.value as Row['format'] })}>
                          <option value="">继承服务配置</option>
                          {thinkingFormats.map(f => <option key={f} value={f}>{f}</option>)}
                        </select>
                      </label>
                      <label>
                        <span className="field-label">
                          支持 reasoning_effort
                          <FieldTip align="end" text="显式声明该 Chat Completions 模型是否接受 reasoning_effort 参数。" />
                        </span>
                        <select value={r.support} onChange={e => change(r.key, { support: e.target.value })}>
                          <option value="">自动识别</option>
                          <option value="true">支持</option>
                          <option value="false">不支持</option>
                        </select>
                      </label>
                    </div>}
                    <label>
                      <span className="field-label">
                        输入限制（inputLimits，JSON）
                        <FieldTip text="配置请求字节数上限（maxRequestBytes）及图片张数、尺寸缩放与压缩策略（images）。" />
                      </span>
                      <textarea className="code-textarea" rows={3} spellCheck={false} value={r.advanced} onChange={e => change(r.key, { advanced: e.target.value })} />
                    </label>
                    {advJsonError && <small className="danger-text">{advJsonError}</small>}
                  </div>
                </details>
              </div>
            </fieldset>

            {probes && <div className="model-probe-bar">
              <div className="model-probe-row">
                <small role="status" className="model-probe-status">
                  {active ? (probes.cancelling ? '正在取消测试…' : '正在测试连接与响应…')
                    : !canTest ? '保存配置后可测试此模型。'
                      : [
                        saved?.textTestedAt ? '文本连接测试通过' : '',
                        saved?.capabilitiesTestedAt ? '流式与工具测试通过' : '',
                      ].filter(Boolean).join(' · ') || '尚未验证'}
                </small>
                <div className="button-row">
                  <button type="button" disabled={!canTest || busy || fetching} onClick={() => saved && void probes.test(saved, false)}>测试文本连接</button>
                  <button type="button" className={canTest && !saved?.capabilitiesTestedAt ? 'primary' : undefined} disabled={!canTest || busy || fetching} onClick={() => saved && void probes.test(saved, true)}>测试流式与工具</button>
                  {active && <button type="button" className="danger" disabled={probes.cancelling} onClick={() => void probes.cancel()}>取消测试</button>}
                  {probes.retry && saved?.id === initial?.id && <button type="button" className="primary" disabled={!canTest || busy || fetching} onClick={() => void probes.retry?.()}>验证并开始聊天</button>}
                </div>
              </div>
              {saved && probes.error?.id === saved.id && <p className="error" role="alert">{probes.error.message}</p>}
            </div>}
          </div>;
        })}
      </div>

      {lastPage > 0 && <div className="pagination-bar">
        <small className="muted">显示第 {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filtered.length)} 项，共 {filtered.length} 个模型</small>
        <div className="button-row">
          <button type="button" disabled={busy || fetching || !currentPage} onClick={() => setPage(currentPage - 1)}>上一页</button>
          <span className="pagination-indicator">{currentPage + 1} / {lastPage + 1}</span>
          <button type="button" disabled={busy || fetching || currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>下一页</button>
        </div>
      </div>}
    </section>

    <div className="model-editor-footer">
      <small className="muted">
        {initial && isDirty ? '有未保存的修改' : ''}
      </small>
      <div className="button-row">
        <button type="button" disabled={busy || fetching} onClick={onCancel}>取消</button>
        <button className="primary" disabled={busy || fetching}>保存模型配置</button>
      </div>
    </div>
  </form>;
}
