import { useState } from 'react';
import { providerPresets } from '../core/provider-presets';
import type { ModelProfileInput } from '../core/model-settings';
import { ModelEditor, protocolNames } from './ModelEditor';

type Props = {
  busy: boolean;
  onCancel: () => void;
  onConnect: (input: ModelProfileInput) => Promise<void>;
  onSaveCustom: (input: ModelProfileInput) => Promise<void>;
};

const presetDescriptions: Record<string, string> = {
  OpenAI: 'Responses 协议 · 自动拉取可用模型目录',
  Anthropic: 'Messages 协议 · 支持 Adaptive 思考',
  DeepSeek: 'Responses 兼容协议 · 轻量快速接入',
};

export function NewModelConnection({ busy, onCancel, onConnect, onSaveCustom }: Props) {
  const [provider, setProvider] = useState(providerPresets[0].name);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const preset = providerPresets.find(item => item.name === provider);

  const selectProvider = (next: string) => {
    if (busy || next === provider) return;
    setApiKey('');
    setShowKey(false);
    setProvider(next);
  };

  const options = [
    ...providerPresets.map(item => ({
      value: item.name,
      title: item.name,
      meta: presetDescriptions[item.name] ?? protocolNames[item.protocol],
    })),
    {
      value: 'custom',
      title: '自定义服务',
      meta: '兼容网关、企业代理或本机推理服务',
    },
  ];

  return <section className="card stack">
    <div className="section-heading">
      <div>
        <h3>添加模型连接</h3>
        <p className="muted">选择常用厂商填入 API Key 即可一键验证连通；使用兼容网关或私有地址请选择「自定义服务」。</p>
      </div>
    </div>

    <div className="provider-grid" role="radiogroup" aria-label="快速选择厂商">
      {options.map(option => {
        const selected = provider === option.value;
        return <div
          key={option.value}
          role="radio"
          aria-checked={selected}
          tabIndex={busy ? -1 : 0}
          className={selected ? 'provider-tile provider-tile-active' : 'provider-tile'}
          onClick={() => selectProvider(option.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              selectProvider(option.value);
            }
          }}
        >
          <strong>{option.title}</strong>
          <small className="muted">{option.meta}</small>
        </div>;
      })}
    </div>

    <label className="sr-select-row">模型厂商<select aria-label="模型厂商" disabled={busy} value={provider} onChange={event => selectProvider(event.target.value)}>
      {providerPresets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
      <option value="custom">自定义服务</option>
    </select></label>

    {preset ? <form className="form" onSubmit={event => {
      event.preventDefault();
      if (busy || !apiKey.trim()) return;
      void onConnect({
        id,
        name: preset.name,
        model: preset.model,
        baseURL: preset.baseURL,
        protocol: preset.protocol,
        expectedVersion: 0,
        apiKey,
        modelCapabilities: { [preset.model]: preset.capabilities },
      });
    }}>
      <div className="preset-summary-box">
        <div className="preset-summary-item">
          <span className="muted">默认验证模型</span>
          <code>{preset.model}</code>
        </div>
        <div className="preset-summary-item">
          <span className="muted">协议与接口</span>
          <span>{protocolNames[preset.protocol]} · <code>{preset.baseURL}</code></span>
        </div>
        <div className="preset-summary-item">
          <span className="muted">预置能力</span>
          <span>
            {preset.capabilities.efforts.length ? `思考档位 ${preset.capabilities.efforts.join(' / ')}` : '默认思考'}
            {preset.capabilities.fast ? ' · 支持 Fast' : ''}
            {preset.name === 'OpenAI' ? ' · 连接后同步密钥模型目录' : ''}
          </span>
        </div>
      </div>

      <label>
        <span>API Key</span>
        <div className="input-with-action">
          <input aria-label="API Key" required type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false}
            placeholder={`输入 ${preset.name} API Key`}
            disabled={busy} value={apiKey} onChange={event => setApiKey(event.target.value)} />
          <button type="button" className="key-visibility-btn" aria-label={showKey ? '隐藏密钥' : '显示密钥'}
            disabled={busy || !apiKey} onClick={() => setShowKey(value => !value)}>
            {showKey ? '隐藏' : '显示'}
          </button>
        </div>
      </label>

      <p className="muted">密钥仅保存在本机私有数据库。点击下方按钮后将发送两轮轻量请求验证流式与工具调用，可能产生极少量调用费用。</p>
      {busy && <div className="notice" role="status">正在保存连接并验证工具调用，请稍候…</div>}

      <div className="button-row">
        <button className="primary" disabled={busy || !apiKey.trim()}>连接并开始聊天</button>
        <button type="button" disabled={busy} onClick={onCancel}>取消</button>
      </div>
    </form> : <ModelEditor embedded busy={busy} onSave={onSaveCustom} onCancel={onCancel} />}
  </section>;
}
