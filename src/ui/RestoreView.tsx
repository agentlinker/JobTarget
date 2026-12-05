import { useState } from 'react';
import type { DataCounts, RestorePreview, RestoreResult } from '../core/restore.ts';
const labels: Record<keyof DataCounts, string> = { tailoredResumes: '定向简历版本', jobs: '岗位关联版本', goals: '目标', plans: '计划（含历史）', materials: '材料版本',
  attempts: '作答', conversations: '会话', messages: '消息' };
export function RestoreView() {
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const action = async (run: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await run(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const confirm = () => action(async () => {
    if (!preview) return;
    const result = await window.workspace.confirmRestore(preview.token);
    sessionStorage.setItem('restore-result', JSON.stringify(result));
    window.location.reload();
  });
  return <section className="card stack"><h2>从备份恢复</h2>
    <p>恢复会替换全部目标与业务记录，模型设置保持不变。替换前会先保存当前数据的安全备份；运行中的会话请先停止。</p>
    <button disabled={busy} onClick={() => void action(async () => {
      setPreview(null); setPreview(await window.workspace.previewRestore());
    })}>选择备份并预览</button>
    {preview && <div className="stack">
      <strong>即将使用：{preview.filename}</strong>
      <p>备份中的目标：{preview.goalNames.slice(0, 20).join('、') || '无目标'}{preview.goalNames.length > 20 ? ` 等 ${preview.goalNames.length} 个` : ''}</p>
      <table><thead><tr><th>记录</th><th>当前工作区</th><th>恢复后</th></tr></thead>
        <tbody>{(Object.keys(labels) as Array<keyof DataCounts>).map(key => <tr key={key}>
          <td>{labels[key]}</td><td>{preview.current[key]}</td><td>{preview.backup[key]}</td></tr>)}</tbody></table>
      {preview.runningRuns > 0 && <p>{preview.runningRuns} 个未结束运行将标记为中断，不会重新执行。</p>}
      <p className="danger">这会替换整个工作区，不是合并。确认后重新加载应用。</p>
      <div className="inline"><button className="primary" disabled={busy} onClick={() => void confirm()}>确认替换全部业务数据</button>
        <button disabled={busy} onClick={() => void action(async () => { await window.workspace.cancelRestore(preview.token); setPreview(null); })}>取消恢复</button></div>
    </div>}
    {busy && <p role="status">正在处理，请等待…</p>}
    {error && <div role="alert" className="error">{error}</div>}
  </section>;
}
export function RestoreNotice() {
  const [result, setResult] = useState<RestoreResult | null>(() => {
    const saved = sessionStorage.getItem('restore-result');
    return saved ? JSON.parse(saved) as RestoreResult : null;
  });
  if (!result) return null;
  return <div role="status" className="notice" style={{ overflowWrap: 'anywhere' }}>
    <p>恢复完成。恢复前的数据已保存于：{result.safetyBackup}</p>
    <p>如需恢复到替换前的数据，在数据管理中选择该安全备份。</p>
    {result.cleanupWarning && <p>{result.cleanupWarning}</p>}
    <button onClick={() => { sessionStorage.removeItem('restore-result'); setResult(null); }}>知道了</button>
  </div>;
}
