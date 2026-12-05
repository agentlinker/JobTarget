import type { Goal } from '../core/models.ts';
import { RestoreView } from './RestoreView.tsx';
import { useState } from 'react';
import type { DataFileKind } from '../core/api.ts';

export function DataView({ goal }: { goal?: Goal }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const save = async (kind: DataFileKind | 'report') => {
    setBusy(true); setError(''); setMessage('');
    try {
      const path = kind === 'report' ? await window.workspace.savePreparationReport(goal!.id) : await window.workspace.saveDataFile(kind);
      setMessage(path ? `已保存：${path}` : '已取消，未创建文件');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <div className="stack"><section className="card stack">
    <h2>保存你的准备记录</h2>
    <h3>单目标准备总结</h3>
    <p>当前目标：{goal?.name ?? '尚未选择目标'}。导出此目标的全部计划、练习与最新评估、每日记录修订及面试复盘，包含来源标识。材料原文和完整会话不在总结范围内。</p>
    <p>总结可能含个人信息，文件未加密。点击后选择保存位置即确认导出，请妥善保管。</p>
    <button disabled={busy || !goal} onClick={() => void save('report')}>导出准备总结（Markdown）</button>
    <h3>完整业务备份与原始数据</h3>
    <p>保存全部目标、计划、材料历史、练习、面试复盘及完整会话，包括已归档的 PDF、Markdown 和 TXT 原文件。早期导入和手填材料只有正文与来源。</p>
    <p>模型设置中的配置与 API Key 不包含在内。文件未加密，材料和会话中的个人信息会原样保留，请妥善保管。</p>
    <p>请选择应用数据目录以外的位置和新的文件名；已有文件不会被覆盖。</p>
    <div className="inline">
      <button className="primary" disabled={busy} onClick={() => void save('backup')}>保存数据库备份</button>
      <button disabled={busy} onClick={() => void save('export')}>导出 JSON 数据</button>
    </div>
    <p>数据库备份保留完整业务记录。JSON 按原始表与字段导出，适合自行处理；JSON 不作为恢复输入，请使用数据库备份。</p>
    {busy && <p role="status">正在选择位置或保存，请等待完成…</p>}
    {message && <p role="status" style={{ overflowWrap: 'anywhere' }}>{message}</p>}
    {error && <div className="error" role="alert">{error}</div>}
  </section><RestoreView /></div>;
}
