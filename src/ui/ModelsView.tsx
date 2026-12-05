import { useEffect, useRef, useState } from 'react';
import type { ModelProfile, ModelProfileInput } from '../core/model-settings.ts';
import { providerName } from '../core/provider-presets';
import { loadCatalog, supportsCatalog } from '../model-catalog';
import { estimatedKB } from './context-size';
import { ModelEditor, protocolNames } from './ModelEditor.tsx';
import { NewModelConnection } from './NewModelConnection';

export function ModelsView({ onConnected }: { onConnected: (profile: ModelProfile) => void }) {
  const mounted = useRef(false);
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [editing, setEditing] = useState<ModelProfile | 'new' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [probeError, setProbeError] = useState<{ id: string; message: string } | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [retryConnection, setRetryConnection] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const items = await window.workspace.listModels();
    setProfiles(items);
    return items;
  };

  useEffect(() => {
    mounted.current = true;
    void refresh()
      .then(items => { if (mounted.current && !items.length) setEditing('new'); })
      .catch(err => setError(String(err)));
    return () => { mounted.current = false; };
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh().catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const test = async (profile: ModelProfile, capabilities: boolean) => {
    setTesting(profile.id);
    setCancelling(false);
    setBusy(true);
    setProbeError(null);
    setError('');
    try {
      if (capabilities) await window.workspace.testModelCapabilities(profile.id, profile.version);
      else await window.workspace.testModel(profile.id, profile.version);
    } catch (e) {
      setProbeError({ id: profile.id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      try { await refresh(); } catch (e) { setError(String(e)); }
      setTesting(null);
      setCancelling(false);
      setBusy(false);
    }
  };

  const saveCustom = async (input: ModelProfileInput) => {
    if (await run(() => window.workspace.saveModel(input, crypto.randomUUID()))) {
      setEditing(null);
      setProbeError(null);
    }
  };

  const verifyAndOpen = async (profile: ModelProfile) => {
    setTesting(profile.id);
    try {
      const ready = await window.workspace.testModelCapabilities(profile.id, profile.version);
      if (mounted.current) onConnected(ready);
    } finally {
      setTesting(null);
      setCancelling(false);
    }
  };

  const connect = async (source: ModelProfileInput | ModelProfile) => {
    await run(async () => {
      const profile = 'expectedVersion' in source
        ? await window.workspace.saveModel(source, crypto.randomUUID())
        : source;
      setRetryConnection(profile.id);
      if ('expectedVersion' in source) setProfiles(current => [...current.filter(item => item.id !== profile.id), profile]);
      setEditing(profile);
      setFilter('');
      if ('expectedVersion' in source && supportsCatalog(profile)) {
        // A key with inference-only permissions can still use the configured default.
        const ids = await loadCatalog(profile).catch(() => null);
        if (ids?.length && !ids.includes(profile.model)) {
          setError('此密钥的模型列表中没有预设模型，请到教练聊天框的「模型选项」中选择模型。');
          return;
        }
      }
      await verifyAndOpen(profile);
    });
  };

  const cancel = async () => {
    if (!testing) return;
    setCancelling(true);
    try {
      await window.workspace.cancelModelTest(testing);
    } catch {
      setError('取消失败，请重试');
      setCancelling(false);
    }
  };

  const connections = profiles.filter(profile => (profile.connectionId ?? profile.id) === profile.id);
  const totalVerified = profiles.filter(item => item.capabilitiesTestedAt).length;
  const query = filter.trim().toLowerCase();
  const visibleConnections = connections.filter(profile => {
    if (!query) return true;
    const groupModels = profiles.filter(item => (item.connectionId ?? item.id) === profile.id).map(item => `${item.model} ${item.modelOptions?.name ?? ''}`);
    return [
      profile.name,
      providerName(profile.baseURL),
      profile.baseURL,
      profile.protocol,
      protocolNames[profile.protocol],
      ...groupModels,
    ].join(' ').toLowerCase().includes(query);
  });

  return <div className="stack">
    <header className="page-header">
      <div>
        <div className="eyebrow">系统设置</div>
        <h2>模型设置</h2>
        <p className="muted">管理大模型服务连接与推理参数；已通过流式与工具验证的模型可用于教练对话与定向简历。</p>
      </div>
      {!editing ? (
        <button className="primary" disabled={busy} onClick={() => { setError(''); setProbeError(null); setEditing('new'); }}>＋ 添加模型</button>
      ) : connections.length > 0 && (
        <button type="button" disabled={busy} onClick={() => { setEditing(null); setProbeError(null); setError(''); }}>← 返回连接列表</button>
      )}
    </header>

    {error && <p role="alert" className="error">{error}</p>}

    {editing === 'new' ? (
      <NewModelConnection busy={busy} onCancel={() => setEditing(null)} onConnect={connect} onSaveCustom={saveCustom} />
    ) : editing ? (
      <ModelEditor
        key={editing.id}
        initial={editing}
        models={profiles.filter(item => (item.connectionId ?? item.id) === editing.id)}
        busy={busy}
        probes={{
          test,
          cancel,
          testing,
          cancelling,
          error: probeError,
          retry: retryConnection === editing.id ? () => connect(editing) : undefined,
        }}
        onCancel={() => { setEditing(null); setProbeError(null); }}
        onSave={saveCustom}
      />
    ) : <>
      {connections.length > 0 && <div className="models-toolbar">
        <label className="models-search-label">
          <span>查找模型</span>
          <input type="search" aria-label="查找模型" value={filter} onChange={event => setFilter(event.target.value)}
            placeholder="按配置名称、模型 ID、厂商或协议筛选…" />
        </label>
        <div className="page-header-meta">
          <span className="badge">{connections.length} 个服务连接</span>
          <span className={totalVerified > 0 ? 'badge badge-success' : 'badge badge-warn'}>
            {totalVerified > 0 ? `${totalVerified} 个模型已就绪` : '尚无已验证模型'}
          </span>
        </div>
      </div>}

      {!connections.length && <section className="card stack">
        <h3>尚未添加模型连接</h3>
        <p className="muted">点击右上角「＋ 添加模型」，选择 OpenAI、Anthropic、DeepSeek 或自定义兼容网关即可开始使用。</p>
      </section>}

      {connections.length > 0 && !visibleConnections.length && <section className="card stack">
        <h3>未找到匹配的模型连接</h3>
        <p className="muted">没有匹配「{filter}」的连接、厂商或模型 ID。</p>
        <div className="button-row">
          <button type="button" onClick={() => setFilter('')}>清空筛选</button>
        </div>
      </section>}

      {visibleConnections.map(profile => {
        const group = profiles.filter(item => (item.connectionId ?? item.id) === profile.id);
        const readyCount = group.filter(item => item.capabilitiesTestedAt).length;
        const provider = providerName(profile.baseURL);
        const previewItems = group.slice(0, 6);
        const defaultWindowKB = estimatedKB(profile.runtime?.defaultContextWindow ?? 272000);
        const threshold = profile.runtime?.thresholdPercent ?? 95;

        return <article className="card connection-card stack" key={profile.id}>
          <div className="section-heading">
            <div>
              <h2>{profile.name}</h2>
              <p className="muted">{provider} · {protocolNames[profile.protocol]} · <code className="endpoint-code">{profile.baseURL}</code></p>
            </div>
            <div className="page-header-meta">
              <span className={readyCount > 0 ? 'badge badge-success' : 'badge badge-warn'}>
                {readyCount > 0 ? `已就绪 ${readyCount} / ${group.length} 个模型` : `待验证 · 共 ${group.length} 个模型`}
              </span>
              <span className={profile.hasKey ? 'badge badge-accent' : 'badge badge-danger'}>
                {profile.hasKey ? '已配置密钥' : '缺少密钥'}
              </span>
            </div>
          </div>

          <div className="connection-models-preview" aria-label="已配置模型概览">
            {previewItems.map(item => <span
              key={item.id}
              className={item.capabilitiesTestedAt ? 'model-chip model-chip-ready' : 'model-chip'}
              title={item.capabilitiesTestedAt ? `${item.model}（已通过流式与工具验证）` : `${item.model}（尚未通过工具验证）`}
            >
              <span className="status-dot" aria-hidden="true" />
              <span className="model-chip-label">{item.modelOptions?.name ?? item.model}</span>
              {item.id === profile.id && <span className="chip-tag">默认</span>}
            </span>)}
            {group.length > previewItems.length && <span className="model-chip muted">+{group.length - previewItems.length} 个更多模型</span>}
          </div>

          <div className="connection-card-footer">
            <small className="muted">
              默认窗口 {defaultWindowKB.toLocaleString('zh-CN', { maximumFractionDigits: 3 })} KB · 自动压缩 {threshold}%
            </small>
            <div className="button-row">
              <button className="primary" disabled={busy} onClick={() => setEditing(profile)}>编辑配置</button>
              <button className="danger" disabled={busy} onClick={() => setRemoving(profile.id)}>删除配置</button>
            </div>
          </div>

          {removing === profile.id && <section role="alert">
            <p>删除「{profile.name}」及其全部模型和保存的凭据？历史会话、工具记录和复习数据保留，继续对话时需选择其他可用模型。正在测试或对话中使用的配置不能删除。</p>
            <div className="button-row">
              <button className="danger" disabled={busy} onClick={() => void run(async () => {
                await window.workspace.removeModel(profile.id, profile.version, crypto.randomUUID());
                setRemoving(null);
              })}>确认删除模型配置</button>
              <button disabled={busy} onClick={() => setRemoving(null)}>保留配置</button>
            </div>
          </section>}
        </article>;
      })}
    </>}
  </div>;
}
