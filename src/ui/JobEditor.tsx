import { MaterialContent, useMaterialContent } from './MaterialContent.tsx';
import { useState } from 'react';
import type { Job, JobInput } from '../core/jobs.ts';
import type { Material } from '../core/materials.ts';

export function JobEditor({ goalId, job, jdMaterial, busy, onSave, onCancel }: {
  goalId: string; job?: Job; jdMaterial?: Material; busy: boolean;
  onSave: (input: JobInput) => Promise<boolean>; onCancel: () => void;
}) {
  const [company, setCompany] = useState(job?.company ?? '');
  const [title, setTitle] = useState(job?.title ?? '');
  const editor = useMaterialContent(jdMaterial);
  return <form className="card form" onSubmit={event => {
    event.preventDefault(); if (editor.blocked) return;
    void onSave({ goalId, jobId: job?.id ?? null, expectedVersion: job?.version ?? 0,
      company, title, jd: { materialId: jdMaterial?.id ?? null, expectedVersion: jdMaterial?.version ?? 0, ...editor.value } }).then(saved => { if (saved) onCancel(); });
  }}><h2>{job ? '编辑岗位' : '添加岗位'}</h2>
    <label>公司<input aria-label="岗位公司" maxLength={200} value={company} onChange={e => setCompany(e.target.value)} placeholder="可暂不填写" /></label>
    <label>岗位名称<input aria-label="岗位名称" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <MaterialContent editor={editor} busy={busy} label="JD 正文" />
    <div className="button-row"><button className="primary" disabled={busy || editor.blocked}>保存岗位</button><button type="button" disabled={busy || editor.loading} onClick={onCancel}>取消</button></div>
  </form>;
}
