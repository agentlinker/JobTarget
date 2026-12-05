import { useEffect, useId, useRef, useState } from 'react';
import { loadCatalog, selectCatalogModel, supportsCatalog } from '../model-catalog';
import { ChatPopup } from './ChatPopup.tsx';
import type { ModelProfile } from '../core/model-settings.ts';
import type { InferenceOptions } from '../core/inference.ts';
import type {Run} from '../agent';
import { contextUsage } from './context-usage.ts';
import { effectiveContextKB, estimatedKB } from './context-size.ts';

function ContextIndicator({ usage, tipId }: { usage: ReturnType<typeof contextUsage>; tipId: string }) {
  const fill = usage.fillPercent;
  return <span className="context-indicator">
    {fill === null ? <span className="context-ring" role="img" aria-label="上下文用量未知" />
      : <span className="context-ring" role="meter" aria-label="上下文占比" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={fill} aria-valuetext={usage.percent}
          style={{ backgroundImage: `conic-gradient(#326854 ${fill}%, #d5dfd9 0)` }} />}
    <span role="tooltip" id={tipId}>
      <span className="context-tip-title">上下文窗口：</span>
      <span className="context-tip-primary">{usage.statusLine}</span>
      <span className="context-tip-secondary">{usage.detailLine}</span>
    </span>
  </span>;
}

export function ChatModelControls({ models, model, detail, disabled, options, onModel, onProfiles, onOptions, onConfigure }: {
  detail: Run | undefined;
  models: ModelProfile[]; model?: ModelProfile; disabled: boolean; options: InferenceOptions;
  onProfiles: (rows: ModelProfile[]) => void; onModel: (id: string) => void; onOptions: (options: InferenceOptions) => void; onConfigure: () => void;
}) {
  const usage = model && contextUsage(detail, model);
  const tipId = useId();
  const [open, setOpen] = useState(false);
  const [requestedConnection, setConnection] = useState('');
  const [pending, setPending] = useState('');
  const [catalog, setCatalog] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current=true; return () => { live.current=false; }; }, []);
  const providers = models.filter(p => (p.connectionId ?? p.id) === p.id);
  const source = providers.find(p => p.id === requestedConnection) ?? providers[0];
  const connection = source?.id ?? '';
  const configured = models.filter(p => (p.connectionId ?? p.id) === connection);
  const configuredByName = new Map(configured.map(p=>[p.model,p]));
  const names = [...new Set([...configured.map(p => p.model), ...catalog])];
  useEffect(() => {
    let active = true;
    setCatalog([]); setNotice('');
    if (open && source && supportsCatalog(source)) {
      setNotice('正在读取模型目录…');
      void loadCatalog(source).then(ids => { if(active){setCatalog(ids); setNotice('');} },
        e => { if(active)setNotice(String(e)); });
    }
    return () => { active=false; };
  }, [open, source?.id, source?.version]);
  const choose = (name:string) => {
    setError('');
    const ready = configuredByName.get(name);
    if(ready?.capabilitiesTestedAt){ onModel(ready.id); setPending(''); }
    else setPending(name);
  };
  const verify = async () => {
    if (!source || !pending || testing) return;
    setTesting(true); setError('');
    try {
      const item = configuredByName.get(pending) ?? await selectCatalogModel(source,pending);
      const ready = await window.workspace.testModelCapabilities(item.id,item.version);
      if(live.current){ onModel(ready.id); setPending(''); }
    } catch(e){ if(live.current)setError(String(e)); }
    finally {
      try { const items=await window.workspace.listModels(); onProfiles(items); }
      catch(e){ if(live.current)setError(String(e)); }
      finally { if(live.current)setTesting(false); }
    }
  };
  const selected = pending || (model?.connectionId===connection ? model.model : '');
  return <ChatPopup title="模型选项" onOpen={() => {
      setConnection(model?.connectionId ?? providers[0]?.id ?? ''); setOpen(true);
      if(!testing){setPending('');setError('');}
    }} onClose={() => setOpen(false)} describedBy={usage ? tipId : undefined}
    trigger={<><span className="chat-model-name">{model?.modelOptions?.name ?? model?.model ?? '选择模型'}</span><span> · {options.effort ?? '默认'} · Fast {options.fast ? '开' : '关'}
      {usage && <ContextIndicator usage={usage} tipId={tipId} />}</span></>}>
    <label>服务商<select aria-label="对话服务商" value={connection} disabled={disabled || testing}
      onChange={e=>{setConnection(e.target.value);setPending('');setCatalog([]);setError('');}}>
      {!providers.length && <option value="">请先添加连接</option>}
      {providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    <label>模型<select aria-label="对话模型" disabled={disabled || testing || !source} value={selected} onChange={e=>choose(e.target.value)}>
      <option value="" disabled>选择模型</option>
      {names.map(name => {
        const entry = configuredByName.get(name);
        return <option key={name} value={name} data-profile-id={entry?.id}>{entry?.modelOptions?.name ?? name}{entry?.capabilitiesTestedAt ? '' : '（需验证）'}</option>;
      })}
    </select></label>
    {!pending && model?.connectionId === connection && model.context?.windowTokens && <small className="muted">
      上下文窗口：{effectiveContextKB(model.context.windowTokens, model.runtime?.thresholdPercent ?? 95).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} KB（原始 {estimatedKB(model.context.windowTokens).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} KB × {model.runtime?.thresholdPercent ?? 95}%）
    </small>}
    {notice && <small role="status">{notice}</small>}
    {error && <small className="error" role="alert">{error}</small>}
    {pending && <button disabled={disabled || testing} title="使用当前连接验证流式回复和工具调用，可能产生少量费用" onClick={()=>void verify()}>
      {testing?'验证中…':'验证并使用此模型'}</button>}
    <label>思考强度<select aria-label="思考强度" title="按模型设置中声明的能力开放；未声明时使用模型默认" disabled={disabled || testing || !!pending || connection !== model?.connectionId || !model?.inferenceCapabilities?.efforts.length}
      value={options.effort ?? ''} onChange={event => onOptions({ ...options, effort: event.target.value ? event.target.value as InferenceOptions['effort'] : undefined })}>
      <option value="">模型默认</option>{model?.inferenceCapabilities?.efforts.map(effort => <option key={effort} value={effort}>{effort}</option>)}
    </select></label>
    <label className="check" title="请求服务商原生快速或优先服务，可能额外收费；是否支持以服务商为准">
      <input type="checkbox" aria-label="Fast 模式" disabled={disabled || testing || !!pending || connection !== model?.connectionId || !model?.inferenceCapabilities?.fast}
        checked={options.fast ?? false} onChange={event => onOptions({ ...options, fast: event.target.checked })} />Fast</label>
    <button type="button" disabled={testing} onClick={event => { event.currentTarget.closest('dialog')?.close(); onConfigure(); }}>模型设置</button>
  </ChatPopup>;
}
