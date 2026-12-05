export interface ExceptionDate { date: string; minutes: number }
export function ExceptionDates({ rows, start, end, onChange }: { rows: ExceptionDate[]; start: string; end: string; onChange: (rows: ExceptionDate[]) => void }) {
  return <fieldset><legend>例外日期（覆盖当天的每周预算，0 表示休息）</legend>
    {rows.map((row, index) => <div className="form-row" key={index}>
      <label>日期<input aria-label={`例外日期 ${index + 1}`} type="date" required min={start} max={end} value={row.date}
        onChange={event => onChange(rows.map((item, i) => i === index ? { ...item, date: event.target.value } : item))} /></label>
      <label>可用分钟<input aria-label={`例外分钟 ${index + 1}`} type="number" min={0} max={1440} required value={row.minutes}
        onChange={event => onChange(rows.map((item, i) => i === index ? { ...item, minutes: Number(event.target.value) } : item))} /></label>
      <button type="button" onClick={() => onChange(rows.filter((_, i) => i !== index))}>删除例外日期 {index + 1}</button>
    </div>)}
    <button type="button" onClick={() => onChange([...rows, { date: '', minutes: 0 }])}>添加例外日期</button>
  </fieldset>;
}
