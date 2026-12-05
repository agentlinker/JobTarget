import {invoke} from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchHistory } from '../core/history-search.ts';
import type { HistoryQuery } from '../core/history-search.ts';
import type { HistoryData } from '../core/history-search.ts';
import { HistoryRecord } from './HistoryRecord.tsx';

const labels = { job: '岗位', goal: '目标', plan: '计划', attempt: '练习', interview: '面试复盘' };
export function HistoryView({ data, goalId }: { data: HistoryData; goalId: string }) {
  const [filter, setFilter] = useState<HistoryQuery>({ query: '', goalId, kind: 'all' });
  const [limit, setLimit] = useState(50);
  const [selected, setSelected] = useState('');
  const detail = useRef<HTMLElement>(null);
  useEffect(() => { if (selected) { detail.current?.focus(); detail.current?.scrollIntoView({ block: 'start' }); } }, [selected]);
  const results = useMemo(() => searchHistory(data, filter), [data, filter]);
  const item = results.find(result => result.key === selected);
  const update = (change: Partial<HistoryQuery>) => { setFilter({ ...filter, ...change }); setLimit(50); setSelected(''); };
  return <div className="stack"><section className="card stack" aria-label="历史查找">
    <h2>查找准备历史</h2><p>按名称、正文或记录标识查找，不修改进度。目标和计划展示当前保存版本及归档计划；面试复盘保留各次修订，练习保留原答和评估历史。</p>
    <div className="form-row">
      <label>搜索内容<input aria-label="历史关键词" placeholder="输入名称、正文或标识" value={filter.query} onChange={event => update({ query: event.target.value })} /></label>
      <label>目标范围<select aria-label="历史目标范围" value={filter.goalId} onChange={event => update({ goalId: event.target.value })}>
        <option value="">全部目标</option>{data.goals.map(goal => <option key={goal.id} value={goal.id}>{goal.name}</option>)}</select></label>
      <label>记录类型<select aria-label="历史记录类型" value={filter.kind} onChange={event => update({ kind: event.target.value as HistoryQuery['kind'] })}>
        <option value="all">全部类型</option>{Object.entries(labels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
    </div>
    <p role="status">共 {results.length} 条，显示 {Math.min(limit, results.length)} 条</p>
    {!results.length && <p>没有匹配记录，请调整关键词或范围。</p>}
    <div aria-label="历史结果">{results.slice(0, limit).map(result => <article className="attempt" key={result.key}>
      <h3>{labels[result.kind]} · {result.title}</h3>
      <p>目标：{data.goals.find(goal => goal.id === result.goalId)?.name ?? result.goalId} · {result.summary}</p>
      <small className="muted">记录：{result.id}</small>
      <button aria-label={`查看记录 ${result.key}`} onClick={() => setSelected(result.key)}>查看原始记录</button>
    </article>)}</div>
    {results.length > limit && <button onClick={() => setLimit(limit + 50)}>显示更多历史</button>}
  </section>{item && <section ref={detail} tabIndex={-1} className="card stack" aria-label="历史原始记录">
    <h2>{labels[item.kind]} · {item.title}</h2><p>只读 · 目标：{data.goals.find(goal => goal.id === item.goalId)?.name} · {item.summary}</p>
    <p>来源标识：{item.id}</p><HistoryRecord item={item} data={data} />
    <button onClick={() => setSelected('')}>关闭记录</button>
  </section>}</div>;
}

export function HistoryPage({goalId}:{goalId:string}){
  const [data,setData]=useState<HistoryData|null>(null),[error,setError]=useState("");
  useEffect(()=>{let live=true;invoke<HistoryData>("history_records").then(d=>{if(live)setData(d)},e=>{if(live)setError(String(e))});return()=>{live=false}},[]);
  if(error)return <p role="alert">{error}</p>;
  return data?<HistoryView key={goalId} data={data} goalId={goalId}/>:<p role="status">正在读取准备记录…</p>;
}
