import { useState } from 'react';
import type { Interview, InterviewInput, InterviewQuestion } from '../core/interviews.ts';
function blankQuestion(): InterviewQuestion { return { id: crypto.randomUUID(), question: '', answer: '', topicId: '', feedback: '', feedbackSource: '', inference: '' }; }
export function InterviewEditor({ goalId, interview, topics, busy, onSave, onCancel }: { goalId: string; interview?: Interview; topics: string[]; busy: boolean;
  onSave: (input: InterviewInput) => Promise<boolean>; onCancel: () => void }) {
  const [title, setTitle] = useState(interview?.title ?? '');
  const [date, setDate] = useState(interview?.date ?? '');
  const [questions, setQuestions] = useState(interview?.questions ?? [blankQuestion()]);
  const [reason, setReason] = useState(interview ? '' : '首次记录');
  return <form className="card form" onSubmit={event => { event.preventDefault();
    void onSave({ goalId, interviewId: interview?.id ?? null, expectedVersion: interview?.version ?? 0, title, date, questions, changeReason: reason }).then(saved => { if (saved) onCancel(); });
  }}><h2>{interview ? '修订面试复盘' : '记录一次面试'}</h2>
    <p className="muted">按回忆记录，不确定处注明“不记得”。面试官反馈必须注明来源；自己的推断单独记录。记录本身不会提升能力状态。</p>
    <label>场次名称<input aria-label="面试场次" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>面试日期<input aria-label="面试日期" type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
    <datalist id="interview-topics">{topics.map(topic => <option key={topic} value={topic} />)}</datalist>
    {questions.map((question, index) => <QuestionFields key={question.id} question={question} index={index}
      onChange={updated => setQuestions(questions.map(item => item.id === question.id ? updated : item))}
      onRemove={() => setQuestions(questions.filter(item => item.id !== question.id))} />)}
    <button type="button" disabled={questions.length >= 50} onClick={() => setQuestions([...questions, blankQuestion()])}>添加面试问题</button>
    <label>修订原因<input aria-label="复盘修订原因" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={busy} onClick={onCancel}>取消</button><button className="primary" disabled={busy || !questions.length}>保存面试复盘</button></div>
  </form>;
}
function QuestionFields({ question, index, onChange, onRemove }: { question: InterviewQuestion; index: number; onChange: (value: InterviewQuestion) => void; onRemove: () => void }) {
  const fields = [{ key: 'question', label: '面试问题', limit: 5000 }, { key: 'answer', label: '当时回答（本人回忆）', limit: 10000 },
    { key: 'feedback', label: '面试官反馈（没有则留空）', limit: 5000 }, { key: 'feedbackSource', label: '反馈来源', limit: 1000 },
    { key: 'inference', label: '个人推断', limit: 5000 }] as const;
  return <fieldset className="form"><legend>问题 {index + 1}</legend>
    <label>关联能力主题（复用已有主题或填写新主题）<input aria-label={`复盘主题 ${index + 1}`} list="interview-topics" required maxLength={200} value={question.topicId} onChange={event => onChange({ ...question, topicId: event.target.value })} /></label>
    {fields.map(field => <label key={field.key}>{field.label}<textarea aria-label={`${field.label} ${index + 1}`} maxLength={field.limit}
      required={field.key === 'question' || field.key === 'feedbackSource' && !!question.feedback.trim()} value={question[field.key]} onChange={event => onChange({ ...question, [field.key]: event.target.value })} /></label>)}
    <button type="button" onClick={onRemove}>移除问题 {index + 1}</button>
  </fieldset>;
}
