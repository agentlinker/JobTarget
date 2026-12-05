import { useEffect, useState } from 'react';
import type { ReminderSettings, ReminderStatus } from '../core/reminders.ts';

export function ReminderSettingsView() {
  const [state, setState] = useState<ReminderStatus | null>(null);
  const [form, setForm] = useState<ReminderSettings | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function load() {
    setBusy(true); setError('');
    try { const next = await window.workspace.getReminders(); setState(next); setForm(next.settings); }
    catch { setError('无法读取系统提醒设置，请检查应用和本地数据目录。'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  async function save() {
    if (!form) return;
    setBusy(true); setError('');
    try { const next = await window.workspace.saveReminders(form); setState(next); setForm(next.settings); }
    catch { setError('保存失败，请检查提醒时间与 IANA 时区（例如 Asia/Shanghai）。'); }
    finally { setBusy(false); }
  }
  return <section className="card stack" aria-label="系统复习提醒">
    <h2>Mac 系统复习提醒</h2>
    <p>默认关闭。启用后每天最多一条，汇总启用计划中到期且未完成的复习和验证任务。通知不会显示简历、公司或项目内容。</p>
    <p>按这里的时区解释任务到期日，提前覆盖未来 30 天。退出应用后由系统处理已接受的排期；超过覆盖期限需再次打开应用。系统专注模式和通知权限可能影响实际送达。</p>
    {error && <p className="error" role="alert">{error}</p>}
    {form && <form className="form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="check"><input aria-label="启用系统提醒" type="checkbox" checked={form.enabled} disabled={busy} onChange={event => setForm({ ...form, enabled: event.target.checked })} />启用系统提醒（保存时申请权限）</label>
      <label>每日时间<input aria-label="提醒时间" type="time" required value={form.time} disabled={busy} onChange={event => setForm({ ...form, time: event.target.value })} /></label>
      <label>提醒时区<input aria-label="提醒时区" required value={form.timezone} disabled={busy} onChange={event => setForm({ ...form, timezone: event.target.value })} /></label>
      <button disabled={busy}>保存提醒设置</button>
    </form>}
    {state && <div aria-label="提醒同步状态">
      <p>保存的开关：{state.settings.enabled ? '开启' : '关闭'} · 系统权限：{state.permission === null ? '未知或不可用' : ['未请求', '未允许', '允许', '临时允许', '临时允许'][state.permission]}</p>
      <p>系统已接受：{state.scheduled} 条 · 覆盖至：{state.through ?? '尚未确认覆盖'}</p>
      <p>已接受排期不等于已经显示通知；过期时间不会补发，已到提醒时间的日期不会因改时间重复提醒。</p>
      {!!state.skippedDates.length && <p className="notice">以下日期因夏令时不存在该时刻而未安排：{state.skippedDates.join('、')}</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
    </div>}
    <button disabled={busy} onClick={() => void load()}>刷新权限并重试同步</button>
  </section>;
}
