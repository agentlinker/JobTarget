import { useEffect, useRef } from 'react';
import Gantt from 'frappe-gantt';
import '../../node_modules/frappe-gantt/dist/frappe-gantt.css';
import type { Plan } from '../core/models.ts';
import { addDays } from '../core/calendar.ts';

const statusLabels = { pending: '待办', in_progress: '进行中', done: '已完成', skipped: '已跳过', cancelled: '已取消' };

function escapeText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function GanttView({ plan, onMove }: { plan: Plan;
  onMove: (taskId: string, startDate: string, endDate: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current || !plan.tasks.length) return;
    const root = container.current;
    const aliases = new Map(plan.tasks.map((task, index) => [task.id, `task-${index}`]));
    const chart = new Gantt(root, plan.tasks.map(task => ({ id: aliases.get(task.id), name: escapeText(`${statusLabels[task.status]} · ${task.title}`), custom_class: `gantt-${task.status}`,
      start: task.startDate, end: task.endDate, progress: task.status === 'done' ? 100 : 0,
      dependencies: task.dependencies.map(id => aliases.get(id)).join(',') })), {
      language: 'zh', view_mode: 'Day', readonly: plan.status !== 'active', readonly_progress: true,
      move_dependencies: false, popup: false,
      scroll_to: addDays(plan.tasks.map(task => task.startDate).sort()[0], -1),
      today_button: false, container_height: 260, column_width: 46,
      on_date_change: (item: { id: string }, start: Date, end: Date) => {
        const task = plan.tasks.find(task => aliases.get(task.id) === item.id)!;
        onMove(task.id, localDate(start), localDate(end));
      },
    });
    return () => { chart.clear(); root.replaceChildren(); };
  }, [plan, onMove]);
  return <section><p className="muted">任务条标注执行状态；灰色虚线为已跳过或已取消，保留原排期供回看，不代表完成。填满仅表示任务完成，不表示能力通过。</p>
    <div className="gantt-frame" ref={container} aria-label="计划甘特图" /></section>;
}
